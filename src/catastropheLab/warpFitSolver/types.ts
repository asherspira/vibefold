export type WarpFieldType = 'attractor' | 'repeller' | 'cusp';

export type FieldTypeFilter = 'auto' | WarpFieldType;

export type SdfScopeId = 'all-core' | 'fast-subset' | 'all-catalog';

export type WarpSeedPattern = 'concentric-ring' | 'patch-3x3' | 'patch-4x4';

export type SymmetryMode = 'none' | 'radial4' | 'mirrorXY';

export type ViewLayerMode = 'vectors-only' | 'fitted-grid';

export type PlacementMode = 'replace' | 'append';

export type WarpPolarityEstimate = 'unwarped' | WarpFieldType;

export interface WarpPin {
  id: number;
  startXY: [number, number]; // Unwarped origin coordinate in [-4, 4]
  targetXY: [number, number]; // Desired warped destination coordinate
  expectThroat: boolean; // True if user wants this point swallowed / cross portal
  weight?: number; // Default 1.0
}

export interface SolverConstraints {
  allowedFieldTypes: WarpFieldType[];
  candidateSdfIds: string[]; // Subset of WORMHOLE_SHAPES
  zDepth: number; // Default 0.0 (can optionally be optimized in [-1.5, 1.5])
  /** When true (default), also optimize anisotropic scale (scaleX/Y/Z) and 3D tilt (rotX/Y). */
  allowAnisotropicTransform?: boolean;
  /** When true, also optimize generator Z-depth within [-1.5, 1.5]. */
  optimizeZDepth?: boolean;
}

export interface SolvedCandidate {
  sdfId: string;
  fieldType: WarpFieldType;
  params: {
    x: number;
    y: number;
    z: number;
    /** In-plane Z-axis roll in radians. */
    rotation: number;
    /** 3D X-axis pitch tilt in radians. */
    rotX: number;
    /** 3D Y-axis yaw tilt in radians. */
    rotY: number;
    /** Anisotropic X-axis scale multiplier (1.0 = uniform). */
    scaleX: number;
    /** Anisotropic Y-axis scale multiplier (1.0 = uniform). */
    scaleY: number;
    /** Anisotropic Z-axis scale multiplier (1.0 = uniform). */
    scaleZ: number;
    distortionStrength: number;
    throatRadius: number;
  };
  /** Pure Euclidean RMS landing error in world units across non-throat pins that landed on the control plane. */
  rmsError: number;
  /** Count of pins whose throat-crossing state disagreed with pin.expectThroat. */
  throatMismatches: number;
  /** Penalized optimization objective (Huber landing error + throat-mismatch penalty) used for ranking. */
  objectiveLoss: number;
  /** Heuristic 0–100% display score combining landing RMS and throat classification accuracy. */
  matchScore: number;
  pinOutcomes: Array<{
    pinId: number;
    actualXY: [number, number];
    crossedThroat: boolean;
    /** Pure geometric error in world units (Euclidean landing error, or radial throat gap if missed). */
    errorDist: number;
  }>;
}

export interface FittedGridVertex {
  startX: number;
  startY: number;
  finalX: number;
  finalY: number;
  crossedThroat: boolean;
}

export type SdfContourSegment = readonly [number, number, number, number];

export interface FittedGridMesh {
  resolution: number;
  /** Row-major grid of size resolution * resolution spanning [-4, +4] x [-4, +4]. */
  vertices: FittedGridVertex[];
  /** Exact 2D z=0 zero-isosurface contour line segments [x1, y1, x2, y2] in world space. */
  contourSegments: SdfContourSegment[];
}

export interface PlotSquare {
  left: number;
  top: number;
  size: number;
}

export interface WarpPinHit {
  pinId: number;
  handle: 'start' | 'target';
}

export interface WarpPinSummary {
  pinCount: number;
  displacedCount: number;
  throatCount: number;
  meanDisplacement: number;
  maxDisplacement: number;
  centroid: [number, number] | null;
  estimatedPolarity: WarpPolarityEstimate;
}
