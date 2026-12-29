import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  CircleDot,
  Clapperboard,
  Compass,
  Eye,
  EyeOff,
  GitBranch,
  Layers,
  LayoutGrid,
  Orbit,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { ShapeBrowserModal } from './polyhedra/ShapeBrowserModal';
import {
  buildWormholeFragmentShader,
  normalizeActiveShapeIds,
  shaderShapeCacheKey,
  WORMHOLE_VERTEX_SHADER,
} from './wormholeShader';
import {
  CATASTROPHE_ISO_FRAGMENT_SHADER,
  CATASTROPHE_ISO_RIEMANN_FRAGMENT_SHADER,
  CATASTROPHE_ISO_RIEMANN_VERTEX_SHADER,
} from './catastropheIsoShader';
import { CatastropheIsoToolbar } from './CatastropheIsoToolbar';
import type { UniverseGridLinePreview } from './GridLineOverridesEditor';
import {
  MultiverseWorkspaceDrawer,
  type UniverseSkyMeta,
  type WorkspaceSelection,
} from './MultiverseWorkspaceDrawer';
import {
  CatastrophePanel,
  CatastropheProbeCard,
  CatastropheSheetLegend,
  type CatastropheLayersState,
} from './CatastrophePanel';
import { CatastropheSpreadsheetModal } from './CatastropheSpreadsheetModal';
import { CatastrophePresetLibraryModal } from './CatastrophePresetLibraryModal';
import {
  WarpFitSolverModal,
  applyCandidateToGraph,
  type WarpPin,
} from '../catastropheLab/warpFitSolver';
import { MatrixEditorModal } from './matrixEditor/MatrixEditorModal';
import {
  getDefaultAxisLabels,
  getPersistedAxisLabels,
  resolveAxisLabels,
} from '../utils/matrixEditor/labels';
import {
  toMatrix3x3Exprs,
  toMatrixExprs,
  type MatrixAxisLabels,
  type MatrixEditorTarget,
  type MatrixExprs,
} from '../utils/matrixEditor/types';
import { MathTelemetryHud } from './MathTelemetryHud';
import {
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../utils/wormholeSdf';
import {
  ensurePolyhedraForShapes,
  isPolyhedronShape,
  polyhedronLoadGeneration,
  subscribePolyhedronLibrary,
} from '../utils/polyhedra/polyhedronLibrary.ts';
import { getRadialGluePassThrough } from '../utils/polyhedra/polyhedronGlue.ts';
import {
  allActivePolyhedraUseConvexFastPath,
  packActivePolyhedra,
} from '../utils/polyhedra/polyhedronGpu.ts';
import {
  applyPaletteThemeToDocument,
  getPaletteTheme,
  loadSavedPaletteId,
  savePaletteId,
  type ResolvedPaletteTheme,
} from '../utils/paletteTheme';
import {
  buildMultiverseTimeline,
  computeRenderDimensions,
  generateMultiverseTourKeyframes,
  resolveKeyframeUniverseIndex,
  sampleMultiverseTimeline,
  sampleTimelinePathInUniverse,
  type CameraKeyframe,
  type InterpolationMode,
  type MovieFormat,
  type MultiverseTimeline,
} from '../utils/wormholeAnimation';
import {
  downloadVideoBlob,
  renderWormholeMovie,
  type RenderedMovieResult,
} from '../utils/wormholeMovieRenderer';
import { detectSkyFileKind, loadHdriTexture } from '../utils/wormholeHdri';
import {
  CATASTROPHE_PRESETS,
  createBlankCatastropheLabGraph,
  createCatastropheLabGraph,
  createDefaultUniverseNode,
  createDefaultWormholeEdge,
  createPresetMultiverseGraph,
  crossMouthWorld,
  detectMouthOverlaps,
  findNearestMouthInUniverse,
  packMultiverseToFloatBuffers,
  type CatastropheLabPresetId,
  type MultiverseGraph,
  type MultiversePresetId,
  type SerializedCameraKeyframe,
  type UniverseNode,
  type WormholeEdge,
} from '../utils/wormholeMultiverse';
import {
  compileMouthsForUniverse,
  createParticle,
  evalCatastropheField2D,
  evalCompiledMouths2D,
  MAX_CATASTROPHE_PARTICLES,
  sampleCatastropheProbe,
  spawnWavefrontBurst,
  stepCatastropheParticles,
  type CatastropheInteractionMode,
  type CompiledMouth,
  type CatastropheParticle,
  type CatastropheProbeSample,
} from '../utils/catastropheParticles';
import {
  DEFAULT_CATASTROPHE_ARROWHEADS,
  drawCanvasArrowhead,
  getArrowheadShaftTrim,
  type CatastropheArrowheadConfig,
} from '../utils/catastropheArrowheads';
import {
  compileCpuMultiverse,
  createDefaultMetricState,
  evalExplorerRayTelemetry,
  evalMetricTelemetry,
  evalSdfJacobianTelemetry,
  type CatastropheMetricState,
  type CpuMultiverse,
  type MathTelemetrySample,
} from '../utils/catastropheMetric';
import {
  EQUATION_COLOR_PALETTE,
  IDENTITY_MAT3,
  MATRIX_EQUATION_PRESETS,
  VIEW_PROJECTION_PRESETS,
  cloneMatrix3x3Exprs,
  compileViewProjection,
  controlToScreenProjected,
  createDefaultViewProjectionState,
  createPlacedMatrixEquation,
  evalMatrixEquationsField2D,
  evaluateViewProjection,
  getAlgebraBackend,
  isIdentityMat3,
  parameterValuesMap,
  screenToControlProjected,
  syncMathParameters,
  type CompiledMatrix3x3,
  type CreatePlacedEquationOptions,
  type EvaluatedViewProjection,
  type Mat3RowMajor,
  type MathParameterDef,
  type MatrixEquationPresetId,
  type ParticleForceSource,
  type PlacedMatrixEquation,
  type ViewProjectionPresetId,
  type ViewProjectionState,
} from '../utils/catastropheEquations';
import { MATH_GLYPH_CATALOG, type MathGlyphEntry } from '../utils/mathGlyphCatalog';
import {
  createEquationRenderCache,
  drawPleccativeOverlay,
  hitTestEquationOrigin,
  hitTestGraphDraggablePoint,
  hitTestGraphExpressionOrigin,
  hitTestGraphKeyPoint,
  renderGraphExpressionsOverlay,
  renderPlacedEquationsOverlay,
  type EquationRenderCache,
} from '../utils/catastropheEquationRenderer';
import {
  compileGraphList,
  isCompiledGeometry,
  type CompiledGraphExpr,
  type GraphExpression,
} from '../utils/mathGraphCore/graphCore';
import {
  DEFAULT_PLECCATIVE_VIEW,
  type PleccativeViewConfig,
} from '../utils/mathGraphCore/pleccativeDual';
import {
  cloneLeadingOps,
  getLeadingOpBoundVars,
} from '../utils/mathGraphCore/leadingOperators';
import { extractLeadingOpsRangeSymbols } from '../utils/mathGraphCore/unionBranches';
import type { KeyPoint } from '../utils/mathGraphCore/keypoints';
import {
  dragTargetsFromSource,
  rewriteLiteralInSource,
  type DragTarget,
} from '../utils/mathGraphCore/tuples';
import { findGraphExpressionPreset } from '../utils/mathGraphCore/presets';
import type { PresetObjectTypeId } from '../utils/catastrophePresetLibrary';
import {
  DEFAULT_ISO_LAYER_VISIBILITY,
  ISO_DEFAULT_PITCH_DEG,
  ISO_DEFAULT_YAW_DEG,
  ISO_DEFAULT_ZOOM,
  ISO_GAP_CSS_PX,
  ISO_LAYERS,
  ISO_MAX_PITCH_DEG,
  ISO_MAX_ZOOM,
  ISO_MIN_PITCH_DEG,
  ISO_MIN_ZOOM,
  clampIsoPitchDeg,
  clampIsoZoom,
  computeIsoStackMetrics,
  isoLayerVisibilityMask,
  isometricLayerAnchor,
  isometricSourcePixel,
  normalizeIsoYawDeg,
  type IsoStackOptions,
} from '../utils/catastropheIso';
import {
  buildPreimageLookupGrid,
  queryPreimageArea,
  samplePlumbLineProbe,
  traceForwardBundle,
  traceRayCurtain,
  type PlumbLineProbeSample,
  type PreimageLookupGrid,
  type RayCurtainAxis,
  type RayInspectorMode,
  type RayTraceResult,
} from '../utils/catastropheRayTracer';
import { renderCatastropheIsoOverlay } from '../utils/catastropheIsoOverlay';
import {
  createBlankAxisDomains,
  DEFAULT_CALIBRATION_SPAN,
  formatAxisDelta,
  formatAxisValue,
  simDeltaToReal,
  simToReal,
  WORLD_ANCHOR_MAX,
  WORLD_ANCHOR_MIN,
  type ControlAxisDomains,
} from '../utils/catastropheDomain';
import {
  BRUSH_FALLOFF_PROFILES,
  clearTargetVectorGrid,
  computeSolverFrameBudget,
  countExcludedPaintedCells,
  countPaintedCells,
  createAutoSeededGraph,
  createTargetVectorGrid,
  evaluateBrushFalloff,
  extractSparseTargets,
  getFalloffHalfPowerRadius,
  groomTargetVectorGrid,
  interpolateCatastropheGraphs,
  InverseSdfSolver,
  SOLVER_PACE_CONFIGS,
  TARGET_VECTOR_GRID_SIZE,
  type BrushFalloffProfile,
  type SolverPace,
  type SolverSeedMode,
  type TargetVectorGrid,
} from '../utils/catastropheSolver';
import {
  packDataTextureToHalfFloatLayer,
  packImageToHalfFloatLayer,
  SkyArrayManager,
} from '../utils/wormholeSkyArray';
import {
  createWormholeParticleTrailsHandle,
  disposeOverlayGroup,
  pickMouthCageFromNdc,
  syncWormholeOverlayGroup,
  syncWormholeParticleTrails,
} from '../utils/wormholeOverlay3d';
import {
  MAX_EXPLORER_PARTICLES,
  MAX_PARTICLE_UNIVERSE_BUCKETS,
  packWormholeParticlesToFloatBuffers,
  PARTICLE_TEXELS_PER_ROW,
  spawnExplorerParticle,
  spawnExplorerParticleVolley,
  stepWormholeParticles3D,
  type ExplorerParticleAimMode,
  type WormholeParticle3D,
} from '../utils/wormholeParticles3d';
import { getSelectedMouthHighlight } from '../utils/explorerSelection';
import {
  AdaptiveRenderScaleMonitor,
  computeEffectivePixelRatio,
  DEFAULT_RENDER_QUALITY,
  MIN_RENDER_QUALITY,
} from '../utils/wormholePerfMonitor';
import {
  copyJsonToClipboard,
  parseCatastropheLabSceneJson,
  parseWormholeExplorerSceneJson,
  readJsonFromClipboard,
  serializeCatastropheLabScene,
  serializeWormholeExplorerScene,
  triggerJsonFileDownload,
} from '../utils/sceneExportJson';
import {
  exportCatastropheLabSvg,
  exportWormholeExplorerSvg,
  type CatastropheVectorLayerFlags,
  type ExplorerVectorLayerFlags,
} from '../utils/vectorLayerExport';
import { Dock, type DockTool } from './ui/Dock';
import { DragFadeContext } from './ui/DragFadeContext';
import { SceneJsonEditorModal } from './ui/SceneJsonEditorModal';
import { VectorExportModal } from './ui/VectorExportModal';
import { SystemCluster } from './explorer/SystemCluster';
import {
  CatastropheGlyphViewer,
  type GlyphCanvasDropResolution,
} from './CatastropheGlyphViewer';
import {
  MultiverseDockPanel,
  NavigateDockPanel,
  ParticlesDockPanel,
  RenderDockPanel,
  SkyDockPanel,
  ThroatDockPanel,
} from './explorer/ExplorerDockPanels';
import { AnimateBar, MovieRenderProgressHud } from './explorer/AnimateBar';
import { VirtualSticks, type VirtualStickState } from './explorer/VirtualSticks';

const DEFAULT_POSITION: [number, number, number] = [0, 0, 3];
const DEFAULT_RADIUS = 1;
const DEFAULT_SHAPE: WormholeShapeId = 0;
const DEFAULT_SHAPE_SCALE: [number, number, number] = [1, 1, 1];
const DEFAULT_GRAVITY = 0.5;
const DEFAULT_STEPS = 80;
const DEFAULT_MAX_CROSSINGS = 8;
const DEFAULT_QUALITY = DEFAULT_RENDER_QUALITY;
const MIN_QUALITY = MIN_RENDER_QUALITY;


function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function detectSoftwareGl(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createFloatTableTexture(
  data: Float32Array,
  width: number,
  height: number
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

function createByteTableTexture(
  data: Uint8Array,
  width: number,
  height: number
): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.colorSpace = THREE.NoColorSpace;
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

interface GridConfig {
  verticalColor: string;
  horizontalColor: string;
  cols: number;
  rows: number;
  rotationY: number;
  rotationX: number;
}

const DEFAULT_GRID_A: GridConfig = {
  verticalColor: '#ff0000',
  horizontalColor: '#0000ff',
  cols: 18,
  rows: 9,
  rotationY: 0,
  rotationX: 0,
};

const DEFAULT_GRID_B: GridConfig = {
  verticalColor: '#00ffff',
  horizontalColor: '#ff00ff',
  cols: 18,
  rows: 9,
  rotationY: 0,
  rotationX: 0,
};

function createInitialGraph(
  preset: MultiversePresetId = 'classic-binary',
  preserve?: MultiverseGraph
): MultiverseGraph {
  const prevA = preserve?.universes.find((u) => u.id === 'A');
  const prevB = preserve?.universes.find((u) => u.id === 'B');
  const prevWh = preserve?.wormholes[0];

  return createPresetMultiverseGraph(preset, {
    position: DEFAULT_POSITION,
    radius: DEFAULT_RADIUS,
    shape: DEFAULT_SHAPE,
    scale: DEFAULT_SHAPE_SCALE,
    gravityRatio: prevWh ? prevWh.gravityRatio : DEFAULT_GRAVITY,
    universeA: {
      mode: prevA ? prevA.skyMode : 'grid',
      grid: prevA
        ? {
            verticalColor: prevA.gridVerticalColor,
            horizontalColor: prevA.gridHorizontalColor,
            cols: prevA.gridCols,
            rows: prevA.gridRows,
            rotationY: prevA.rotationY,
            rotationX: prevA.rotationX,
            lonOverrides: prevA.gridLonOverrides,
            latOverrides: prevA.gridLatOverrides,
          }
        : DEFAULT_GRID_A,
      isHdr: prevA ? prevA.isHdr : false,
      exposureEv: prevA ? prevA.exposureEv : 0,
      textureLayer: prevA ? prevA.textureLayer : -1,
    },
    universeB: {
      mode: prevB ? prevB.skyMode : 'grid',
      grid: prevB
        ? {
            verticalColor: prevB.gridVerticalColor,
            horizontalColor: prevB.gridHorizontalColor,
            cols: prevB.gridCols,
            rows: prevB.gridRows,
            rotationY: prevB.rotationY,
            rotationX: prevB.rotationX,
            lonOverrides: prevB.gridLonOverrides,
            latOverrides: prevB.gridLatOverrides,
          }
        : DEFAULT_GRID_B,
      isHdr: prevB ? prevB.isHdr : false,
      exposureEv: prevB ? prevB.exposureEv : 0,
      textureLayer: prevB ? prevB.textureLayer : -1,
    },
  });
}


function applyThemeToMultiverseGraph(
  source: MultiverseGraph,
  theme: ResolvedPaletteTheme
): MultiverseGraph {
  const pairs = theme.wormhole.universeGridPairs;
  if (pairs.length === 0) return source;
  return {
    ...source,
    universes: source.universes.map((u, idx) => {
      const pair = pairs[idx % pairs.length];
      return {
        ...u,
        gridVerticalColor: pair.verticalColor,
        gridHorizontalColor: pair.horizontalColor,
      };
    }),
  };
}

function createThemePalVecs(): THREE.Vector3[] {
  return Array.from({ length: 36 }, () => new THREE.Vector3());
}

function createIsoRimVecs(): THREE.Vector3[] {
  return Array.from({ length: 7 }, () => new THREE.Vector3());
}

function syncThemeToUniforms(
  theme: ResolvedPaletteTheme,
  palVecs: THREE.Vector3[],
  isDarkUniform: { value: number },
  isoUniforms: {
    uBgBottom: { value: THREE.Vector3 };
    uBgTop: { value: THREE.Vector3 };
    uGlassBase: { value: THREE.Vector3 };
    uRimColors: { value: THREE.Vector3[] };
  }
): void {
  const setSlot = (idx: number, rgb: readonly [number, number, number]) => {
    palVecs[idx].set(rgb[0], rgb[1], rgb[2]);
  };
  const c = theme.catastrophe;
  const w = theme.wormhole;
  setSlot(0, w.skyBgRgb);
  setSlot(1, c.flatSheet);
  setSlot(2, c.foldedSheet);
  setSlot(3, c.bounceCap);
  for (let i = 0; i < 6; i++) {
    setSlot(4 + i, c.regimes[i % c.regimes.length]);
  }
  setSlot(10, c.gridX);
  setSlot(11, c.gridY);
  setSlot(12, c.gridAxis);
  setSlot(13, c.arrowFlat);
  setSlot(14, c.arrowFlatHi);
  setSlot(15, c.arrowOther);
  setSlot(16, c.arrowOtherHi);
  setSlot(17, c.arrowTurned);
  setSlot(18, c.arrowTurnedHi);
  setSlot(19, c.foldGlow);
  setSlot(20, c.foldCore);
  setSlot(21, c.doorRim);
  setSlot(22, c.doorCore);
  setSlot(23, c.topoSeam);
  setSlot(24, c.metricSpoke);
  setSlot(25, c.metricRing);
  setSlot(26, c.metricPin);
  setSlot(27, w.diagnosticBounceCap);
  for (let i = 0; i < 6; i++) {
    setSlot(28 + i, w.diagnosticRegions[i % w.diagnosticRegions.length]);
  }
  setSlot(34, w.diagnosticFoldGlow);
  setSlot(35, w.diagnosticFoldCore);
  isDarkUniform.value = theme.isDark ? 1.0 : 0.0;

  isoUniforms.uBgBottom.value.set(c.isoBgBottom[0], c.isoBgBottom[1], c.isoBgBottom[2]);
  isoUniforms.uBgTop.value.set(c.isoBgTop[0], c.isoBgTop[1], c.isoBgTop[2]);
  isoUniforms.uGlassBase.value.set(c.isoGlassBase[0], c.isoGlassBase[1], c.isoGlassBase[2]);
  for (let i = 0; i < 7; i++) {
    const rim = c.isoRimRgb[i % c.isoRimRgb.length];
    isoUniforms.uRimColors.value[i].set(rim[0], rim[1], rim[2]);
  }
}

interface WormholeTabProps {
  uiVisible?: boolean;
  onToggleUi?: () => void;
}

export const WormholeTab: React.FC<WormholeTabProps> = ({
  uiVisible: uiVisibleProp,
  onToggleUi: onToggleUiProp,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<() => void>(() => {});
  const frameMouthRef = useRef<
    (universeIndex: number, position: [number, number, number], radius: number) => void
  >(() => {});
  const enterThroatRef = useRef<() => void>(() => {});
  const centerDirectRef = useRef<() => void>(() => {});
  const applySizeRef = useRef<() => void>(() => {});
  const uploadUniverseSkyRef = useRef<(universeId: string, file: File) => void>(() => {});
  const clearUniverseSkyRef = useRef<(universeId: string) => void>(() => {});
  const clearAllSkiesRef = useRef<(keepIds?: Set<string>) => void>(() => {});
  const captureKeyframeRef = useRef<() => CameraKeyframe | null>(() => null);
  const applyKeyframeRef = useRef<(keyframe: CameraKeyframe) => void>(() => {});
  const renderMovieRef = useRef<
    | ((params: {
        timeline: MultiverseTimeline;
        durationSeconds: number;
        format: MovieFormat;
        onProgress: (frame: number, total: number, width: number, height: number) => void;
        signal: AbortSignal;
      }) => Promise<RenderedMovieResult>)
    | null
  >(null);
  const renderAbortRef = useRef<AbortController | null>(null);

  const [internalUiVisible, setInternalUiVisible] = useState(true);
  const isUiVisible = uiVisibleProp !== undefined ? uiVisibleProp : internalUiVisible;
  const toggleUi = () => {
    if (onToggleUiProp) {
      onToggleUiProp();
    } else {
      setInternalUiVisible((prev) => !prev);
    }
  };
  const toggleUiRef = useRef(toggleUi);
  toggleUiRef.current = toggleUi;

  // Active photographic color palette (skins UI, Wormhole Explorer, and Catastrophe Lab)
  const [activePaletteId, setActivePaletteId] = useState<string>(() => loadSavedPaletteId());
  const activeTheme = useMemo(() => getPaletteTheme(activePaletteId), [activePaletteId]);
  const activeThemeRef = useRef<ResolvedPaletteTheme>(activeTheme);

  // Single source of truth for the entire multiverse topology
  const [graph, setGraph] = useState<MultiverseGraph>(() =>
    applyThemeToMultiverseGraph(createInitialGraph('classic-binary'), activeTheme)
  );
  const [activePreset, setActivePreset] = useState<MultiversePresetId | 'custom'>('classic-binary');
  const [skyMetaById, setSkyMetaById] = useState<Record<string, UniverseSkyMeta>>({});

  // Multiverse Architect, unified selection, and 3D Wireframe Overlay state
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceSelection, setWorkspaceSelection] = useState<WorkspaceSelection>({
    type: 'universe',
    id: 'A',
  });
  const [showOverlay3d, setShowOverlay3d] = useState(false);
  const [showSelfMarker, setShowSelfMarker] = useState(true);

  // 3D Wormhole Explorer rolling particles state
  const [explorerParticleCount, setExplorerParticleCount] = useState(0);
  const [explorerParticlesRunning, setExplorerParticlesRunning] = useState(true);
  const [explorerShowTrails, setExplorerShowTrails] = useState(true);
  const [explorerPlaceParticles, setExplorerPlaceParticles] = useState(false);
  const [explorerParticleAimMode, setExplorerParticleAimMode] =
    useState<ExplorerParticleAimMode>('nearest-mouth');
  const [explorerThrowSpeed, setExplorerThrowSpeed] = useState(3.6);
  const [explorerBallRadius, setExplorerBallRadius] = useState(0.16);
  const [explorerSimSpeed, setExplorerSimSpeed] = useState(1.0);
  const [explorerParticleDamping, setExplorerParticleDamping] = useState(0.0);

  // Shared single-popover slot across Dock tools & System Cluster, plus Animate popover & touch sticks
  const [activePopover, setActivePopover] = useState<string | null>(null);
  const [animatePopoverOpen, setAnimatePopoverOpen] = useState<boolean>(true);
  const [draggingControlId, setDraggingControlId] = useState<string | null>(null);
  const [virtualSticksEnabled, setVirtualSticksEnabled] = useState<boolean>(false);
  const virtualStickRef = useRef<VirtualStickState>({
    moveX: 0,
    moveZ: 0,
    lookYaw: 0,
    moveY: 0,
  });

  // Isolated application workspace mode: 'explorer' vs 'catastrophe' (Catastrophe Lab, default)
  const [appMode, setAppMode] = useState<'explorer' | 'catastrophe'>('catastrophe');

  // Isolated Catastrophe Lab state (never mutates Wormhole Explorer graph or camera)
  const [catastrophePreset, setCatastrophePreset] = useState<CatastropheLabPresetId | 'custom'>('custom');
  const [catastropheGraph, setCatastropheGraph] = useState<MultiverseGraph>(() =>
    createBlankCatastropheLabGraph()
  );
  const [polyEpoch, setPolyEpoch] = useState(0);
  useEffect(() => subscribePolyhedronLibrary(() => setPolyEpoch(polyhedronLoadGeneration())), []);
  const [selectedGeneratorId, setSelectedGeneratorId] = useState<string | null>(null);
  const [orthoScale, setOrthoScale] = useState<number>(4.0);
  const [controlCenter, setControlCenter] = useState<[number, number]>([0, 0]);
  const [controlGridDensity, setControlGridDensity] = useState<number>(1.5);
  const [axisDomains, setAxisDomains] = useState<ControlAxisDomains>(() =>
    createBlankAxisDomains()
  );
  const [catastropheLayers, setCatastropheLayers] = useState<CatastropheLayersState>({
    cartesianGrid: true,
    displacementVectors: true,
    forceVectors: true,
    bifurcationFolds: true,
    phaseRegimes: true,
    calcBoundary: true,
  });
  const [arrowheadStyles, setArrowheadStyles] = useState<CatastropheArrowheadConfig>(() => ({
    ...DEFAULT_CATASTROPHE_ARROWHEADS,
  }));
  const [catastropheSpreadsheetOpen, setCatastropheSpreadsheetOpen] = useState<boolean>(false);
  const [presetLibraryTab, setPresetLibraryTab] = useState<PresetObjectTypeId | null>(null);
  const [warpSolverOpen, setWarpSolverOpen] = useState<boolean>(false);
  const [lastWarpSolverPins, setLastWarpSolverPins] = useState<WarpPin[]>([]);
  const [matrixEditorRequest, setMatrixEditorRequest] = useState<
    { host: 'view-projection' } | { host: 'matrix-equation'; equationId: string } | null
  >(null);
  const [catastropheViewportSize, setCatastropheViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 1280, height: 720 });

  // Catastrophe Lab interactive particle probes & emitter state
  const [catastropheInteractionMode, setCatastropheInteractionMode] =
    useState<CatastropheInteractionMode>('pan');
  const [particlesRunning, setParticlesRunning] = useState<boolean>(true);
  const [particleSpeed, setParticleSpeed] = useState<number>(1.0);
  const [particleDamping, setParticleDamping] = useState<number>(0.75);
  const [particleCount, setParticleCount] = useState<number>(0);
  const [catastropheReadout, setCatastropheReadout] = useState<{
    source: 'hover' | 'launch' | 'particle';
    worldX: number;
    worldY: number;
    driftX: number;
    driftY: number;
    regimeId?: string;
  } | null>(null);
  const [catastropheProbe, setCatastropheProbe] = useState<CatastropheProbeSample | null>(null);
  const [catastropheIso, setCatastropheIso] = useState(false);
  const catastropheIsoRef = useRef(false);
  const [isoLayerVisible, setIsoLayerVisible] = useState<boolean[]>(() => [
    ...DEFAULT_ISO_LAYER_VISIBILITY,
  ]);
  const isoLayerVisibleRef = useRef<boolean[]>(isoLayerVisible);
  const [isoSpread, setIsoSpread] = useState<number>(1.0);
  const isoSpreadRef = useRef<number>(1.0);
  const [isoYawDeg, setIsoYawDeg] = useState<number>(ISO_DEFAULT_YAW_DEG);
  const isoYawDegRef = useRef<number>(ISO_DEFAULT_YAW_DEG);
  const [isoPitchDeg, setIsoPitchDeg] = useState<number>(ISO_DEFAULT_PITCH_DEG);
  const isoPitchDegRef = useRef<number>(ISO_DEFAULT_PITCH_DEG);
  const [isoZoom, setIsoZoom] = useState<number>(ISO_DEFAULT_ZOOM);
  const isoZoomRef = useRef<number>(ISO_DEFAULT_ZOOM);
  const [isoPairVectors, setIsoPairVectors] = useState<boolean>(false);
  const isoPairVectorsRef = useRef<boolean>(false);
  const [isoRiemannFold, setIsoRiemannFold] = useState<boolean>(false);
  const isoRiemannFoldRef = useRef<boolean>(false);
  const [isoShowSdfWireframe, setIsoShowSdfWireframe] = useState<boolean>(true);
  const isoShowSdfWireframeRef = useRef<boolean>(true);
  const hoveredIsoLayerRef = useRef<number | null>(null);
  const isoLayerOpacityRef = useRef<number[]>([1, 1, 1, 1, 1, 1, 1]);

  // Isometric 3D Ray Trajectory Inspector & Plumb-Line Probe state
  const [isoRayMode, setIsoRayMode] = useState<RayInspectorMode>('forward');
  const isoRayModeRef = useRef<RayInspectorMode>('forward');
  const [isoForwardBundle3x3, setIsoForwardBundle3x3] = useState<boolean>(false);
  const isoForwardBundle3x3Ref = useRef<boolean>(false);
  const [isoForwardGridSnap, setIsoForwardGridSnap] = useState<boolean>(false);
  const isoForwardGridSnapRef = useRef<boolean>(false);
  const [isoInverseRadius, setIsoInverseRadius] = useState<number>(0.15);
  const isoInverseRadiusRef = useRef<number>(0.15);
  const [isoInversePulseDir, setIsoInversePulseDir] = useState<'down' | 'up'>('down');
  const isoInversePulseDirRef = useRef<'down' | 'up'>('down');
  const [isoCurtainAxis, setIsoCurtainAxis] = useState<RayCurtainAxis>('x');
  const isoCurtainAxisRef = useRef<RayCurtainAxis>('x');
  const [isoCurtainSlice, setIsoCurtainSlice] = useState<number>(0);
  const isoCurtainSliceRef = useRef<number>(0);
  const [isoCurtainRayCount, setIsoCurtainRayCount] = useState<number>(32);
  const isoCurtainRayCountRef = useRef<number>(32);
  const [isoCurtainWidth, setIsoCurtainWidth] = useState<number>(1);
  const isoCurtainWidthRef = useRef<number>(1);
  const [isoRayPinned, setIsoRayPinned] = useState<boolean>(false);
  const isoRayPinnedRef = useRef<boolean>(false);

  // Temporary non-committed preview for scrolling through sky lat/lon reference lines
  const gridLinePreviewRef = useRef<UniverseGridLinePreview | null>(null);
  const gridLinePreviewVersionRef = useRef<number>(0);
  const handlePreviewGridLine = useCallback((preview: UniverseGridLinePreview | null) => {
    const prev = gridLinePreviewRef.current;
    if (
      prev === preview ||
      (prev &&
        preview &&
        prev.universeId === preview.universeId &&
        prev.axis === preview.axis &&
        prev.index === preview.index &&
        prev.color === preview.color)
    ) {
      return;
    }
    gridLinePreviewRef.current = preview;
    gridLinePreviewVersionRef.current += 1;
    dirtyRef.current = true;
  }, []);
  const [isoRaySummary, setIsoRaySummary] = useState<{ rayCount: number; branchCount: number }>({
    rayCount: 0,
    branchCount: 0,
  });
  const isoRaySummaryRef = useRef<{ rayCount: number; branchCount: number }>({
    rayCount: 0,
    branchCount: 0,
  });
  const isoRaySelectionRef = useRef<
    | { kind: 'forward'; startXY: [number, number] }
    | { kind: 'inverse'; targetXY: [number, number]; layerIndex: number }
    | null
  >(null);
  const isoActiveRaysRef = useRef<RayTraceResult[]>([]);
  const isoPlumbProbeRef = useRef<PlumbLineProbeSample | null>(null);
  const isoPlumbPinnedXYRef = useRef<[number, number] | null>(null);
  const isoRayDirtyRef = useRef<boolean>(true);
  const isoPreimageCacheRef = useRef<{ key: string; grid: PreimageLookupGrid } | null>(null);
  const isoPulseStartSecRef = useRef<number>(0);
  const isoCpuMvCacheRef = useRef<{ graph: MultiverseGraph; mv: CpuMultiverse } | null>(null);
  const [metricState, setMetricState] = useState<CatastropheMetricState>(() =>
    createDefaultMetricState()
  );
  const metricStateRef = useRef<CatastropheMetricState>(metricState);
  const [mathHudOpen, setMathHudOpen] = useState<boolean>(true);
  const mathHudOpenRef = useRef<boolean>(mathHudOpen);
  const [mathCursorSticky, setMathCursorSticky] = useState<boolean>(false);
  const mathCursorStickyRef = useRef<boolean>(false);
  const [mathTelemetry, setMathTelemetry] = useState<MathTelemetrySample | null>(null);
  const telemetryWorldRef = useRef<[number, number]>([0, 0]);
  const telemetryNdcRef = useRef<[number, number]>([0, 0]);
  const telemetryDirtyRef = useRef<boolean>(true);
  const particleCanvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<CatastropheParticle[]>([]);
  const particleBurstIndexRef = useRef<number>(0);
  const particleOverlayDirtyRef = useRef<boolean>(true);

  // Spatial 3×3 Matrix Equations & Independent 3×3 2D View Projection Matrix state
  const [viewProjection, setViewProjection] = useState<ViewProjectionState>(() =>
    createDefaultViewProjectionState()
  );
  const [mathParameters, setMathParameters] = useState<MathParameterDef[]>([]);
  const [matrixEquations, setMatrixEquations] = useState<PlacedMatrixEquation[]>([]);
  const [graphExpressions, setGraphExpressions] = useState<GraphExpression[]>([]);
  const [pleccativeView, setPleccativeView] = useState<PleccativeViewConfig>(
    DEFAULT_PLECCATIVE_VIEW
  );
  const nextGraphExprIdRef = useRef<number>(0);
  const lastParamSliderChangeAtRef = useRef<number>(0);
  const paramSliderSettleTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (paramSliderSettleTimerRef.current !== null) {
        window.clearTimeout(paramSliderSettleTimerRef.current);
      }
    };
  }, []);
  const [selectedEquationId, setSelectedEquationId] = useState<string | null>(null);
  const [selectedGraphExpressionId, setSelectedGraphExpressionId] = useState<string | null>(null);
  const [isDraggingGlyph, setIsDraggingGlyph] = useState<boolean>(false);
  const [particleForceSource, setParticleForceSource] =
    useState<ParticleForceSource>('combined');

  const compiledViewProjection = useMemo(
    () => compileViewProjection(viewProjection.entries),
    [viewProjection.entries]
  );

  const compiledEquationsMap = useMemo<Map<string, CompiledMatrix3x3>>(() => {
    const map = new Map<string, CompiledMatrix3x3>();
    for (const eq of matrixEquations) {
      map.set(eq.id, getAlgebraBackend(eq.algebra).compileMatrix3x3(eq.matrix));
    }
    return map;
  }, [matrixEquations]);

  const compiledGraphExpressionsMap = useMemo<Map<string, CompiledGraphExpr>>(
    () =>
      compileGraphList(graphExpressions, {
        pleccativeView: pleccativeView.enabled,
      }),
    [graphExpressions, pleccativeView.enabled]
  );

  const mathParamValues = useMemo(
    () => parameterValuesMap(mathParameters),
    [mathParameters]
  );

  const lastValidViewProjRef = useRef<{ mat: Mat3RowMajor; inv: Mat3RowMajor }>({
    mat: IDENTITY_MAT3,
    inv: IDENTITY_MAT3,
  });

  const evaluatedViewProjection = useMemo<EvaluatedViewProjection>(() => {
    const res = evaluateViewProjection(
      compiledViewProjection,
      mathParamValues,
      lastValidViewProjRef.current.mat,
      lastValidViewProjRef.current.inv
    );
    if (!res.hasErrors && !res.isSingular) {
      lastValidViewProjRef.current = { mat: res.mat, inv: res.inv };
    }
    return res;
  }, [compiledViewProjection, mathParamValues]);

  const collectGraphRowFreeSymbols = (
    expr: Pick<GraphExpression, 'visible' | 'leadingOps'>,
    compiled: CompiledGraphExpr | undefined,
    out: Set<string>
  ) => {
    if (!expr.visible || !compiled || compiled.error !== null) return;
    const isParametricOrPolar =
      compiled.kind === 'parametric' ||
      compiled.kind === 'polar' ||
      compiled.kind === 'polyline-family' ||
      (isCompiledGeometry(compiled) && compiled.closedFamily);
    const boundVars =
      compiled.kind === 'definition'
        ? new Set<string>()
        : new Set<string>(getLeadingOpBoundVars(expr.leadingOps));
    for (const sym of compiled.symbols) {
      if (isParametricOrPolar && (sym === 't' || sym === 'theta')) continue;
      if (boundVars.has(sym)) continue;
      out.add(sym);
    }
    if (compiled.kind !== 'definition' && expr.leadingOps && expr.leadingOps.length > 0) {
      const rangeSyms = extractLeadingOpsRangeSymbols(
        expr.leadingOps,
        compiled.resolvedDefinitions
      );
      for (const sym of rangeSyms) {
        out.add(sym);
      }
    }
  };

  // Auto-discover free parameter symbols (e.g. a, k, sx, sy) across the projection matrix, placed equations, and visible graph expressions
  useEffect(() => {
    const discovered = new Set<string>(compiledViewProjection.symbols);
    for (const compiled of compiledEquationsMap.values()) {
      for (const sym of compiled.symbols) {
        discovered.add(sym);
      }
    }
    for (const expr of graphExpressions) {
      collectGraphRowFreeSymbols(expr, compiledGraphExpressionsMap.get(expr.id), discovered);
    }
    setMathParameters((prev) => {
      const next = syncMathParameters(prev, Array.from(discovered));
      if (
        next.length === prev.length &&
        next.every((p, idx) => p.name === prev[idx].name)
      ) {
        return prev;
      }
      return next;
    });
  }, [compiledViewProjection, compiledEquationsMap, graphExpressions, compiledGraphExpressionsMap]);

  const viewProjectionRef = useRef<ViewProjectionState>(viewProjection);
  const compiledViewProjRef = useRef<CompiledMatrix3x3>(compiledViewProjection);
  const evaluatedViewProjRef = useRef<EvaluatedViewProjection>(evaluatedViewProjection);
  const mathParametersRef = useRef<MathParameterDef[]>(mathParameters);
  const mathParamValuesRef = useRef<Record<string, number>>(mathParamValues);
  const mathParamAnimDirRef = useRef<Record<string, 1 | -1>>({});
  const matrixEquationsRef = useRef<PlacedMatrixEquation[]>(matrixEquations);
  const compiledEquationsRef = useRef<Map<string, CompiledMatrix3x3>>(compiledEquationsMap);
  const graphExpressionsRef = useRef<GraphExpression[]>(graphExpressions);
  const pleccativeViewRef = useRef<PleccativeViewConfig>(pleccativeView);
  const compiledGraphExpressionsRef = useRef<Map<string, CompiledGraphExpr>>(
    compiledGraphExpressionsMap
  );
  const selectedEquationIdRef = useRef<string | null>(selectedEquationId);
  const selectedGraphExpressionIdRef = useRef<string | null>(selectedGraphExpressionId);
  const particleForceSourceRef = useRef<ParticleForceSource>(particleForceSource);
  const equationRenderCacheRef = useRef<EquationRenderCache>(createEquationRenderCache());
  const placeEquationAtRef = useRef<(wx: number, wy: number) => void>(() => {});
  const updateEquationOriginRef = useRef<(id: string, ox: number, oy: number) => void>(() => {});
  const updateGraphExpressionOriginRef = useRef<(id: string, ox: number, oy: number) => void>(() => {});

  // Catastrophe Lab vector grooming brush & live inverse SDF solver state
  const [brushRadius, setBrushRadius] = useState<number>(1.35);
  const [brushStrength, setBrushStrength] = useState<number>(0.65);
  const [brushFalloff, setBrushFalloff] = useState<BrushFalloffProfile>('parabolic');
  const [paintedCellCount, setPaintedCellCount] = useState<number>(0);
  const [excludedPaintedCellCount, setExcludedPaintedCellCount] = useState<number>(0);
  const [solverSeedMode, setSolverSeedMode] = useState<SolverSeedMode>('optimize-existing');
  const [solverPace, setSolverPace] = useState<SolverPace>('normal');
  const [isSolving, setIsSolving] = useState<boolean>(false);
  const [solverFitError, setSolverFitError] = useState<number | null>(null);
  const [solverEvaluations, setSolverEvaluations] = useState<number>(0);
  const targetGridRef = useRef<TargetVectorGrid>(createTargetVectorGrid());
  const solverRef = useRef<InverseSdfSolver | null>(null);
  const isSolvingRef = useRef<boolean>(false);
  const solverBestGraphRef = useRef<MultiverseGraph | null>(null);
  const solverElapsedSecRef = useRef<number>(0);
  const solverSettlingRef = useRef<boolean>(false);
  const solverSettleRemainingRef = useRef<number>(0);
  const brushRadiusRef = useRef<number>(brushRadius);
  const brushStrengthRef = useRef<number>(brushStrength);
  const brushFalloffRef = useRef<BrushFalloffProfile>(brushFalloff);
  const solverPaceRef = useRef<SolverPace>(solverPace);

  // Global raymarcher & observer state
  const [maxSteps, setMaxSteps] = useState(DEFAULT_STEPS);
  const [maxCrossings, setMaxCrossings] = useState(DEFAULT_MAX_CROSSINGS);
  const [diagnosticMode, setDiagnosticMode] = useState<0 | 1 | 2>(0);
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [room, setRoom] = useState<number>(0);
  const [hud, setHud] = useState({ x: 0, y: 0, z: -0.15, distance: 3.15, gap: 2.15 });
  const [shaderError, setShaderError] = useState<string | null>(null);

  // Stage 4: Multi-keyframe multiverse camera choreography & offline movie rendering state
  const [keyframes, setKeyframes] = useState<CameraKeyframe[]>([]);
  const [interpMode, setInterpMode] = useState<InterpolationMode>('smoothstep');
  const [durationSec, setDurationSec] = useState<number>(6);
  const [durationInput, setDurationInput] = useState<string>('6');
  const [loopAnim, setLoopAnim] = useState<boolean>(false);
  const [movieFormat, setMovieFormat] = useState<MovieFormat>('mp4');
  const [isPlayingAnim, setIsPlayingAnim] = useState(false);
  const [animProgress, setAnimProgress] = useState(0);
  const [renderStatus, setRenderStatus] = useState<{
    active: boolean;
    frame: number;
    total: number;
    width: number;
    height: number;
    format: MovieFormat;
  } | null>(null);
  const [renderNotice, setRenderNotice] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  const [slowAtThroat, setSlowAtThroat] = useState<boolean>(true);

  // Live overlap validation across all universes
  const overlaps = useMemo(() => detectMouthOverlaps(graph), [graph]);

  // Live compiled Stage 4 multiverse camera timeline
  const timeline = useMemo(
    () => buildMultiverseTimeline(keyframes, graph, interpMode, { slowAtThroat }),
    [keyframes, graph, interpMode, slowAtThroat]
  );

  // Keep active universe index clamped when universes are deleted
  useEffect(() => {
    if (graph.universes.length > 0 && room >= graph.universes.length) {
      const clamped = graph.universes.length - 1;
      roomRef.current = clamped;
      setRoom(clamped);
    }
  }, [graph.universes.length, room]);

  const appModeRef = useRef<'explorer' | 'catastrophe'>(appMode);
  const catastropheGraphRef = useRef<MultiverseGraph>(catastropheGraph);
  const orthoScaleRef = useRef<number>(orthoScale);
  const controlCenterRef = useRef<[number, number]>(controlCenter);
  const controlGridDensityRef = useRef<number>(controlGridDensity);
  const axisDomainsRef = useRef<ControlAxisDomains>(axisDomains);
  const catastropheLayersRef = useRef<CatastropheLayersState>(catastropheLayers);
  const arrowheadStylesRef = useRef<CatastropheArrowheadConfig>(arrowheadStyles);
  const catastropheInteractionModeRef = useRef<CatastropheInteractionMode>(
    catastropheInteractionMode
  );
  const selectedGeneratorIdRef = useRef<string | null>(selectedGeneratorId);
  const particlesRunningRef = useRef<boolean>(particlesRunning);
  const particleSpeedRef = useRef<number>(particleSpeed);
  const particleDampingRef = useRef<number>(particleDamping);
  const graphRef = useRef(graph);
  const overlapsRef = useRef(overlaps);
  const workspaceSelectionRef = useRef(workspaceSelection);
  const showOverlay3dRef = useRef(showOverlay3d);
  const showSelfMarkerRef = useRef(showSelfMarker);
  const explorerParticlesRef = useRef<WormholeParticle3D[]>([]);
  const explorerParticlesRunningRef = useRef(explorerParticlesRunning);
  const explorerShowTrailsRef = useRef(explorerShowTrails);
  const explorerPlaceParticlesRef = useRef(explorerPlaceParticles);
  const explorerParticleAimModeRef = useRef<ExplorerParticleAimMode>(explorerParticleAimMode);
  const explorerThrowSpeedRef = useRef(explorerThrowSpeed);
  const explorerBallRadiusRef = useRef(explorerBallRadius);
  const explorerSimSpeedRef = useRef(explorerSimSpeed);
  const explorerParticleDampingRef = useRef(explorerParticleDamping);
  const throwSingleParticleRef = useRef<() => void>(() => {});
  const throwVolleyParticlesRef = useRef<() => void>(() => {});
  const clearExplorerParticlesRef = useRef<() => void>(() => {});
  const stepsRef = useRef(maxSteps);
  const maxCrossingsRef = useRef(maxCrossings);
  const diagnosticModeRef = useRef<0 | 1 | 2>(diagnosticMode);
  const qualityRef = useRef(quality);
  const roomRef = useRef(room);
  const timelineRef = useRef<MultiverseTimeline>(timeline);
  const durationSecRef = useRef<number>(durationSec);
  const loopAnimRef = useRef<boolean>(loopAnim);
  const isPlayingAnimRef = useRef(false);
  const animProgressRef = useRef(0);
  const isRenderingMovieRef = useRef(false);
  const perfMonitorRef = useRef<AdaptiveRenderScaleMonitor>(new AdaptiveRenderScaleMonitor());
  const dirtyRef = useRef(true);
  const isoCompositeDirtyRef = useRef(false);
  const overlayDirtyRef = useRef(true);
  const polyEpochRef = useRef(0);
  const targetGridVersionRef = useRef(0);
  const lastPaintedCellCountRef = useRef(paintedCellCount);
  const lastExcludedPaintedCellCountRef = useRef(excludedPaintedCellCount);

  const catastropheGraphChanged =
    !isSolvingRef.current &&
    !solverSettlingRef.current &&
    catastropheGraph !== catastropheGraphRef.current;

  const themeChanged = activeTheme !== activeThemeRef.current;

  const viewProjChanged =
    evaluatedViewProjection.mat !== evaluatedViewProjRef.current.mat ||
    evaluatedViewProjection.inv !== evaluatedViewProjRef.current.inv;

  const matrixEquationsChanged =
    matrixEquations !== matrixEquationsRef.current ||
    selectedEquationId !== selectedEquationIdRef.current ||
    mathParamValues !== mathParamValuesRef.current;

  const pleccativeViewChanged =
    pleccativeView !== pleccativeViewRef.current ||
    (pleccativeView.enabled &&
      pleccativeView.showLattice &&
      controlGridDensity !== controlGridDensityRef.current);

  const graphExpressionsChanged =
    graphExpressions !== graphExpressionsRef.current ||
    selectedGraphExpressionId !== selectedGraphExpressionIdRef.current ||
    pleccativeViewChanged;

  const shaderStateChanged =
    themeChanged ||
    appMode !== appModeRef.current ||
    catastropheIso !== catastropheIsoRef.current ||
    metricState !== metricStateRef.current ||
    catastropheGraphChanged ||
    orthoScale !== orthoScaleRef.current ||
    controlCenter !== controlCenterRef.current ||
    controlGridDensity !== controlGridDensityRef.current ||
    catastropheLayers !== catastropheLayersRef.current ||
    arrowheadStyles !== arrowheadStylesRef.current ||
    viewProjChanged ||
    graph !== graphRef.current ||
    overlaps !== overlapsRef.current ||
    maxSteps !== stepsRef.current ||
    maxCrossings !== maxCrossingsRef.current ||
    diagnosticMode !== diagnosticModeRef.current ||
    showSelfMarker !== showSelfMarkerRef.current ||
    explorerShowTrails !== explorerShowTrailsRef.current ||
    quality !== qualityRef.current ||
    room !== roomRef.current;

  const isoLayerVisibilityChanged = themeChanged || isoLayerVisible !== isoLayerVisibleRef.current;
  const isoStackChanged =
    isoSpread !== isoSpreadRef.current ||
    isoYawDeg !== isoYawDegRef.current ||
    isoPitchDeg !== isoPitchDegRef.current ||
    isoZoom !== isoZoomRef.current ||
    isoPairVectors !== isoPairVectorsRef.current ||
    isoRiemannFold !== isoRiemannFoldRef.current;
  const isoRayConfigChanged =
    catastropheGraphChanged ||
    catastropheIso !== catastropheIsoRef.current ||
    orthoScale !== orthoScaleRef.current ||
    controlCenter !== controlCenterRef.current ||
    isoRayMode !== isoRayModeRef.current ||
    isoForwardBundle3x3 !== isoForwardBundle3x3Ref.current ||
    isoInverseRadius !== isoInverseRadiusRef.current ||
    isoCurtainAxis !== isoCurtainAxisRef.current ||
    isoCurtainSlice !== isoCurtainSliceRef.current ||
    isoCurtainRayCount !== isoCurtainRayCountRef.current ||
    isoCurtainWidth !== isoCurtainWidthRef.current;
  const isoOverlayChanged =
    isoStackChanged ||
    isoLayerVisibilityChanged ||
    isoShowSdfWireframe !== isoShowSdfWireframeRef.current ||
    isoInversePulseDir !== isoInversePulseDirRef.current ||
    isoRayPinned !== isoRayPinnedRef.current;

  const overlay3dChanged =
    themeChanged ||
    appMode !== appModeRef.current ||
    graph !== graphRef.current ||
    room !== roomRef.current ||
    workspaceSelection !== workspaceSelectionRef.current ||
    showOverlay3d !== showOverlay3dRef.current ||
    timeline !== timelineRef.current;

  const overlay2dChanged =
    themeChanged ||
    appMode !== appModeRef.current ||
    metricState !== metricStateRef.current ||
    catastropheGraphChanged ||
    orthoScale !== orthoScaleRef.current ||
    controlCenter !== controlCenterRef.current ||
    axisDomains !== axisDomainsRef.current ||
    catastropheLayers !== catastropheLayersRef.current ||
    arrowheadStyles !== arrowheadStylesRef.current ||
    catastropheInteractionMode !== catastropheInteractionModeRef.current ||
    selectedGeneratorId !== selectedGeneratorIdRef.current ||
    viewProjChanged ||
    matrixEquationsChanged ||
    graphExpressionsChanged ||
    mathHudOpen !== mathHudOpenRef.current ||
    mathCursorSticky !== mathCursorStickyRef.current ||
    paintedCellCount !== lastPaintedCellCountRef.current ||
    excludedPaintedCellCount !== lastExcludedPaintedCellCountRef.current ||
    isoOverlayChanged ||
    isoRayConfigChanged ||
    polyEpoch !== polyEpochRef.current;

  const mathTelemetryStateChanged =
    mathHudOpen !== mathHudOpenRef.current ||
    mathCursorSticky !== mathCursorStickyRef.current ||
    matrixEquationsChanged;

  const shouldRedrawForOverlay3d =
    overlay3dChanged &&
    appMode === 'explorer' &&
    (showOverlay3d || showOverlay3dRef.current);

  activeThemeRef.current = activeTheme;
  appModeRef.current = appMode;
  catastropheIsoRef.current = catastropheIso;
  isoLayerVisibleRef.current = isoLayerVisible;
  isoSpreadRef.current = isoSpread;
  isoYawDegRef.current = isoYawDeg;
  isoPitchDegRef.current = isoPitchDeg;
  isoZoomRef.current = isoZoom;
  isoPairVectorsRef.current = isoPairVectors;
  isoRiemannFoldRef.current = isoRiemannFold;
  isoShowSdfWireframeRef.current = isoShowSdfWireframe;
  isoRayModeRef.current = isoRayMode;
  isoForwardBundle3x3Ref.current = isoForwardBundle3x3;
  isoForwardGridSnapRef.current = isoForwardGridSnap;
  isoInverseRadiusRef.current = isoInverseRadius;
  isoInversePulseDirRef.current = isoInversePulseDir;
  isoCurtainAxisRef.current = isoCurtainAxis;
  isoCurtainSliceRef.current = isoCurtainSlice;
  isoCurtainRayCountRef.current = isoCurtainRayCount;
  isoCurtainWidthRef.current = isoCurtainWidth;
  isoRayPinnedRef.current = isoRayPinned;
  metricStateRef.current = metricState;
  mathHudOpenRef.current = mathHudOpen;
  mathCursorStickyRef.current = mathCursorSticky;
  if (catastropheGraphChanged) {
    catastropheGraphRef.current = catastropheGraph;
  }
  orthoScaleRef.current = orthoScale;
  controlCenterRef.current = controlCenter;
  controlGridDensityRef.current = controlGridDensity;
  axisDomainsRef.current = axisDomains;
  catastropheLayersRef.current = catastropheLayers;
  arrowheadStylesRef.current = arrowheadStyles;
  catastropheInteractionModeRef.current = catastropheInteractionMode;
  selectedGeneratorIdRef.current = selectedGeneratorId;
  viewProjectionRef.current = viewProjection;
  compiledViewProjRef.current = compiledViewProjection;
  evaluatedViewProjRef.current = evaluatedViewProjection;
  mathParametersRef.current = mathParameters;
  mathParamValuesRef.current = mathParamValues;
  matrixEquationsRef.current = matrixEquations;
  compiledEquationsRef.current = compiledEquationsMap;
  graphExpressionsRef.current = graphExpressions;
  pleccativeViewRef.current = pleccativeView;
  compiledGraphExpressionsRef.current = compiledGraphExpressionsMap;
  selectedEquationIdRef.current = selectedEquationId;
  selectedGraphExpressionIdRef.current = selectedGraphExpressionId;
  particleForceSourceRef.current = particleForceSource;
  particlesRunningRef.current = particlesRunning;
  particleSpeedRef.current = particleSpeed;
  particleDampingRef.current = particleDamping;
  brushRadiusRef.current = brushRadius;
  brushStrengthRef.current = brushStrength;
  brushFalloffRef.current = brushFalloff;
  solverPaceRef.current = solverPace;
  isSolvingRef.current = isSolving;
  graphRef.current = graph;
  overlapsRef.current = overlaps;
  workspaceSelectionRef.current = workspaceSelection;
  showOverlay3dRef.current = showOverlay3d;
  showSelfMarkerRef.current = showSelfMarker;
  explorerParticlesRunningRef.current = explorerParticlesRunning;
  explorerShowTrailsRef.current = explorerShowTrails;
  explorerPlaceParticlesRef.current = explorerPlaceParticles;
  explorerParticleAimModeRef.current = explorerParticleAimMode;
  explorerThrowSpeedRef.current = explorerThrowSpeed;
  explorerBallRadiusRef.current = explorerBallRadius;
  explorerSimSpeedRef.current = explorerSimSpeed;
  explorerParticleDampingRef.current = explorerParticleDamping;
  stepsRef.current = maxSteps;
  maxCrossingsRef.current = maxCrossings;
  diagnosticModeRef.current = diagnosticMode;
  qualityRef.current = quality;
  roomRef.current = room;
  timelineRef.current = timeline;
  durationSecRef.current = durationSec;
  loopAnimRef.current = loopAnim;
  lastPaintedCellCountRef.current = paintedCellCount;
  lastExcludedPaintedCellCountRef.current = excludedPaintedCellCount;

  if (shaderStateChanged || shouldRedrawForOverlay3d) {
    dirtyRef.current = true;
    telemetryDirtyRef.current = true;
  }
  if (isoLayerVisibilityChanged || isoStackChanged) {
    isoCompositeDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  }
  if (isoRayConfigChanged || polyEpoch !== polyEpochRef.current) {
    isoRayDirtyRef.current = true;
  }
  if (mathTelemetryStateChanged) {
    telemetryDirtyRef.current = true;
  }
  if (overlay3dChanged) {
    overlayDirtyRef.current = true;
  }
  if (overlay2dChanged) {
    particleOverlayDirtyRef.current = true;
    polyEpochRef.current = polyEpoch;
  }

  // Apply the active photographic palette to :root CSS custom properties & dark/light class
  useEffect(() => {
    applyPaletteThemeToDocument(activeTheme);
    savePaletteId(activeTheme.id);
  }, [activeTheme]);

  // Close active Dock / System Cluster popover on Escape
  useEffect(() => {
    if (!activePopover) return;
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setActivePopover(null);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('keydown', handleEsc);
    };
  }, [activePopover]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const canvas = document.createElement('canvas');
    const contextAttrs: WebGLContextAttributes = {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    };
    const gl =
      (canvas.getContext('webgl2', contextAttrs) as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl2', {
        ...contextAttrs,
        powerPreference: 'default',
      }) as WebGL2RenderingContext | null);

    if (!gl) {
      setShaderError(
        'WebGL2 context could not be created (the browser may have temporarily blocked WebGL after a GPU reset). Reload the page to restore hardware rendering.'
      );
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        context: gl,
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setShaderError(
        'WebGL2 renderer failed to initialize. Reload the page to retry.'
      );
      return;
    }

    if (!renderer.capabilities.isWebGL2) {
      renderer.dispose();
      setShaderError('WebGL2 is required for the multiverse wormhole renderer.');
      return;
    }

    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.debug.onShaderError = (glCtx, program) => {
      const log = glCtx.getProgramInfoLog(program) || 'Wormhole shader failed to link.';
      console.error(log);
      setShaderError(log);
    };
    container.appendChild(renderer.domElement);
    renderer.domElement.className = 'block h-full w-full touch-none select-none';
    renderer.domElement.style.touchAction = 'none';

    let contextLost = false;
    let skyVersion = 0;
    let lastPackedMode: 'explorer' | 'catastrophe' | null = null;
    let lastPackedGraph: MultiverseGraph | null = null;
    let lastPackedSkyVersion = -1;
    let lastPackedPreviewVersion = -1;
    let isoTargetPopulated = false;
    const specializedMaterials = new Map<string, THREE.ShaderMaterial>();
    const MAX_CACHED_SHADERS = 24;

    const disposeSpecializedMaterials = () => {
      for (const mat of specializedMaterials.values()) {
        mat.dispose();
      }
      specializedMaterials.clear();
    };

    const onContextLost = (event: Event) => {
      event.preventDefault();
      contextLost = true;
      perfMonitorRef.current.markIdleOrPaused();
      setShaderError('WebGL context lost. Waiting for GPU recovery…');
    };
    const onContextRestored = () => {
      contextLost = false;
      setShaderError(null);
      perfMonitorRef.current.markIdleOrPaused();
      disposeSpecializedMaterials();
      lastPackedGraph = null;
      isoTargetPopulated = false;
      dirtyRef.current = true;
      overlayDirtyRef.current = true;
    };
    const onVisibilityChange = () => {
      perfMonitorRef.current.markIdleOrPaused();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);
    document.addEventListener('visibilitychange', onVisibilityChange);
    perfMonitorRef.current.reset();

    const isSoftwareGl = detectSoftwareGl(renderer);
    const maxGpuTexSize = renderer.capabilities.maxTextureSize || 2048;
    const skyLayerWidth = isSoftwareGl ? 1024 : Math.min(2048, maxGpuTexSize);
    const skyLayerHeight = Math.max(512, Math.floor(skyLayerWidth / 2));
    const skyArrayManager = new SkyArrayManager(skyLayerWidth, skyLayerHeight);
    const objectUrls = new Map<string, string>();
    const loadSeqById = new Map<string, number>();

    // Always resolve fresh textureLayer indices from SkyArrayManager right before packing
    const buildRenderGraph = (): MultiverseGraph => {
      if (appModeRef.current === 'catastrophe') {
        return catastropheGraphRef.current;
      }
      const current = graphRef.current;
      const preview = gridLinePreviewRef.current;
      return {
        universes: current.universes.map((u) => {
          const base = {
            ...u,
            textureLayer: skyArrayManager.getLayerIndex(u.id),
          };
          if (!preview || preview.universeId !== u.id) return base;
          if (preview.axis === 'lon') {
            return {
              ...base,
              gridLonOverrides: {
                ...(u.gridLonOverrides ?? {}),
                [preview.index]: preview.color,
              },
            };
          }
          return {
            ...base,
            gridLatOverrides: {
              ...(u.gridLatOverrides ?? {}),
              [preview.index]: preview.color,
            },
          };
        }),
        wormholes: current.wormholes,
      };
    };

    let packedGraph = packMultiverseToFloatBuffers(buildRenderGraph());
    lastPackedMode = appModeRef.current;
    lastPackedGraph =
      appModeRef.current === 'catastrophe' ? catastropheGraphRef.current : graphRef.current;
    lastPackedSkyVersion = appModeRef.current === 'catastrophe' ? 0 : skyVersion;
    lastPackedPreviewVersion =
      appModeRef.current === 'catastrophe' ? 0 : gridLinePreviewVersionRef.current;
    let universeDataTex = createFloatTableTexture(
      packedGraph.universeData,
      packedGraph.universeWidth,
      packedGraph.universeHeight
    );
    let mouthDataTex = createFloatTableTexture(
      packedGraph.mouthData,
      packedGraph.mouthWidth,
      packedGraph.mouthHeight
    );
    let gridOverrideTex = createByteTableTexture(
      packedGraph.gridOverrideData,
      packedGraph.gridOverrideWidth,
      packedGraph.gridOverrideHeight
    );

    let packedParticles = packWormholeParticlesToFloatBuffers(explorerParticlesRef.current);
    const particleDataTex = createFloatTableTexture(
      packedParticles.data,
      PARTICLE_TEXELS_PER_ROW,
      MAX_EXPLORER_PARTICLES
    );
    const particleUniRangeVecs = Array.from(
      { length: MAX_PARTICLE_UNIVERSE_BUCKETS },
      () => new THREE.Vector2(0, 0)
    );
    const particleUniBoundVecs = Array.from(
      { length: MAX_PARTICLE_UNIVERSE_BUCKETS },
      () => new THREE.Vector4(0, 0, 0, 0)
    );
    let lastPackedParticleCount = -1;

    const uniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCameraPos: { value: new THREE.Vector3() },
      uCameraQuat: { value: new THREE.Vector4(0, 0, 0, 1) },
      uMaxSteps: { value: DEFAULT_STEPS },
      uMaxCrossings: { value: DEFAULT_MAX_CROSSINGS },
      uDiagnosticMode: { value: 0 },
      uAppMode: { value: appModeRef.current === 'catastrophe' ? 1 : 0 },
      uOrthoScale: { value: 4.0 },
      uControlCenter: { value: new THREE.Vector2(0, 0) },
      uViewProjInv: { value: new THREE.Matrix3() },
      uControlGridDensity: { value: 1.5 },
      uCatastropheLayers: { value: new THREE.Vector4(1, 1, 1, 1) },
      uArrowHeadStyles: {
        value: new THREE.Vector4(
          DEFAULT_CATASTROPHE_ARROWHEADS.baseFlat,
          DEFAULT_CATASTROPHE_ARROWHEADS.baseFolded,
          DEFAULT_CATASTROPHE_ARROWHEADS.baseOtherWorld,
          0
        ),
      },
      uSolverMode: { value: 0 },
      uMetricPreset: { value: 0 },
      uMetricPin: { value: new THREE.Vector2(0, 0) },
      uMetricParams: { value: new THREE.Vector4(1, 0, 0, 0) },
      uStartUniverse: { value: 0 },
      uUniverseCount: { value: packedGraph.universeCount },
      uMouthCount: { value: packedGraph.mouthCount },
      uUniverseData: { value: universeDataTex },
      uMouthData: { value: mouthDataTex },
      uPolyData: { value: createFloatTableTexture(new Float32Array(16), 1, 1) },
      uPolyActiveCount: { value: 0 },
      uPolyTexWidth: { value: 1 },
      uPolyTexHeight: { value: 1 },
      uRadialPassThrough: { value: 0 },
      uGridLineOverrides: { value: gridOverrideTex },
      uSkyArray: { value: skyArrayManager.getTexture() },
      uThemePal: { value: createThemePalVecs() },
      uThemeIsDark: { value: activeThemeRef.current.isDark ? 1.0 : 0.0 },
      uShowSelfMarker: { value: showSelfMarkerRef.current ? 1.0 : 0.0 },
      uParticleCount: { value: 0 },
      uParticleData: { value: particleDataTex },
      uParticleUniRange: { value: particleUniRangeVecs },
      uParticleUniBound: { value: particleUniBoundVecs },
    };

    const extractActiveShapeIds = (g: MultiverseGraph): number[] =>
      normalizeActiveShapeIds(g.wormholes.map((w) => w.shape));

    let activeShapeIds = extractActiveShapeIds(
      appModeRef.current === 'catastrophe' ? catastropheGraphRef.current : graphRef.current
    );
    let lastPolyGeneration = -1;
    const refreshPolyTexture = (shapeIds: readonly number[]) => {
      const hasPoly = shapeIds.some((id) => isPolyhedronShape(id));
      if (!hasPoly && uniforms.uPolyActiveCount.value === 0) {
        uniforms.uRadialPassThrough.value = getRadialGluePassThrough() ? 1 : 0;
        lastPolyGeneration = polyhedronLoadGeneration();
        return;
      }
      const packedPoly = packActivePolyhedra(shapeIds);
      const prev = uniforms.uPolyData.value as THREE.DataTexture;
      prev.dispose();
      uniforms.uPolyData.value = createFloatTableTexture(
        packedPoly.data,
        packedPoly.width,
        packedPoly.height
      );
      uniforms.uPolyActiveCount.value = packedPoly.activeCount;
      uniforms.uPolyTexWidth.value = packedPoly.width;
      uniforms.uPolyTexHeight.value = packedPoly.height;
      uniforms.uRadialPassThrough.value = getRadialGluePassThrough() ? 1 : 0;
      lastPolyGeneration = polyhedronLoadGeneration();
    };
    refreshPolyTexture(activeShapeIds);
    void ensurePolyhedraForShapes(activeShapeIds);
    const unsubscribePoly = subscribePolyhedronLibrary(() => {
      if (activeShapeIds.some((id) => isPolyhedronShape(id))) {
        dirtyRef.current = true;
        particleOverlayDirtyRef.current = true;
        isoRayDirtyRef.current = true;
      }
    });

    const getSpecializedMaterial = (
      shapeIds: readonly number[],
      isometricLayers: boolean
    ): THREE.ShaderMaterial => {
      const key = shaderShapeCacheKey(shapeIds, isometricLayers);
      const existing = specializedMaterials.get(key);
      if (existing) {
        // Refresh LRU order
        specializedMaterials.delete(key);
        specializedMaterials.set(key, existing);
        return existing;
      }
      if (specializedMaterials.size >= MAX_CACHED_SHADERS) {
        const oldestKey = specializedMaterials.keys().next().value;
        if (oldestKey !== undefined) {
          const oldest = specializedMaterials.get(oldestKey);
          specializedMaterials.delete(oldestKey);
          oldest?.dispose();
        }
      }
      const created = new THREE.ShaderMaterial({
        uniforms,
        vertexShader: WORMHOLE_VERTEX_SHADER,
        fragmentShader: buildWormholeFragmentShader(shapeIds, isometricLayers),
        glslVersion: THREE.GLSL3,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      specializedMaterials.set(key, created);
      return created;
    };

    const quadScene = new THREE.Scene();
    const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    // Single oversized clip-space triangle avoids the interior bottom-left -> top-right
    // diagonal seam of a two-triangle PlaneGeometry(2, 2), preventing 2x2 quad helper
    // derivative artifacts across the screen.
    const fullscreenTriGeo = new THREE.BufferGeometry();
    fullscreenTriGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(
        new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]),
        3
      )
    );
    const quad = new THREE.Mesh(fullscreenTriGeo, getSpecializedMaterial(activeShapeIds, false));
    quad.frustumCulled = false;
    quadScene.add(quad);

    // One attachment for the flat composite plus one per isometric sheet.
    const isoTarget = new THREE.WebGLRenderTarget(1, 1, {
      count: 8,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
    });
    for (const tex of isoTarget.textures) {
      tex.colorSpace = THREE.NoColorSpace;
    }
    const isoUniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uGap: { value: ISO_GAP_CSS_PX },
      uScale: { value: 0.5 },
      uPlaneScale: { value: 0.5 * Math.sqrt(1.5) },
      uZScale: { value: 1.0 },
      uYawCosSin: {
        value: new THREE.Vector2(
          Math.cos((ISO_DEFAULT_YAW_DEG * Math.PI) / 180),
          Math.sin((ISO_DEFAULT_YAW_DEG * Math.PI) / 180)
        ),
      },
      uPitchSinCos: {
        value: new THREE.Vector2(
          Math.sin((ISO_DEFAULT_PITCH_DEG * Math.PI) / 180),
          Math.cos((ISO_DEFAULT_PITCH_DEG * Math.PI) / 180)
        ),
      },
      uLayerMask: { value: isoLayerVisibilityMask(DEFAULT_ISO_LAYER_VISIBILITY) },
      uSkipBaseLayers: { value: 0 },
      uLayerZOff: { value: [0, 0, 0, 0, 0, 0, 0] },
      uLayerOpacity: { value: [1, 1, 1, 1, 1, 1, 1] },
      uLayer0: { value: isoTarget.textures[1] },
      uLayer1: { value: isoTarget.textures[2] },
      uLayer2: { value: isoTarget.textures[3] },
      uLayer3: { value: isoTarget.textures[4] },
      uLayer4: { value: isoTarget.textures[5] },
      uLayer5: { value: isoTarget.textures[6] },
      uLayer6: { value: isoTarget.textures[7] },
      uBgBottom: { value: new THREE.Vector3() },
      uBgTop: { value: new THREE.Vector3() },
      uGlassBase: { value: new THREE.Vector3() },
      uRimColors: { value: createIsoRimVecs() },
    };
    let lastSyncedThemeId = activeThemeRef.current.id;
    syncThemeToUniforms(
      activeThemeRef.current,
      uniforms.uThemePal.value,
      uniforms.uThemeIsDark,
      isoUniforms
    );
    const isoMaterial = new THREE.ShaderMaterial({
      uniforms: isoUniforms,
      vertexShader: WORMHOLE_VERTEX_SHADER,
      fragmentShader: CATASTROPHE_ISO_FRAGMENT_SHADER,
      glslVersion: THREE.GLSL3,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const isoScene = new THREE.Scene();
    const isoQuad = new THREE.Mesh(fullscreenTriGeo, isoMaterial);
    isoQuad.frustumCulled = false;
    isoQuad.renderOrder = 0;
    isoScene.add(isoQuad);

    const isoUpperUniforms = {
      ...isoUniforms,
      uSkipBaseLayers: { value: 2 },
    };
    const isoUpperMaterial = new THREE.ShaderMaterial({
      uniforms: isoUpperUniforms,
      vertexShader: WORMHOLE_VERTEX_SHADER,
      fragmentShader: CATASTROPHE_ISO_FRAGMENT_SHADER,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    const isoUpperQuad = new THREE.Mesh(fullscreenTriGeo, isoUpperMaterial);
    isoUpperQuad.frustumCulled = false;
    isoUpperQuad.renderOrder = 3;
    isoUpperQuad.visible = false;
    isoScene.add(isoUpperQuad);

    const isoRiemannGeo = new THREE.PlaneGeometry(1, 1, 96, 96);
    const isoRiemannFlatUniforms = {
      uResolution: isoUniforms.uResolution,
      uScale: isoUniforms.uScale,
      uPlaneScale: isoUniforms.uPlaneScale,
      uZScale: isoUniforms.uZScale,
      uYawCosSin: isoUniforms.uYawCosSin,
      uPitchSinCos: isoUniforms.uPitchSinCos,
      uSeamZ: { value: 0 },
      uHalfGap: { value: 0 },
      uSheetRole: { value: 0.0 },
      uOpacity: { value: 1.0 },
      uRimColor: { value: new THREE.Vector3() },
      uGlassBase: isoUniforms.uGlassBase,
      uCreaseColor: { value: new THREE.Vector3() },
      uLayer0: isoUniforms.uLayer0,
      uLayer1: isoUniforms.uLayer1,
    };
    const isoRiemannFlatMat = new THREE.ShaderMaterial({
      uniforms: isoRiemannFlatUniforms,
      vertexShader: CATASTROPHE_ISO_RIEMANN_VERTEX_SHADER,
      fragmentShader: CATASTROPHE_ISO_RIEMANN_FRAGMENT_SHADER,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: true,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const isoRiemannFlatMesh = new THREE.Mesh(isoRiemannGeo, isoRiemannFlatMat);
    isoRiemannFlatMesh.frustumCulled = false;
    isoRiemannFlatMesh.renderOrder = 1;
    isoRiemannFlatMesh.visible = false;
    isoScene.add(isoRiemannFlatMesh);

    const isoRiemannFoldUniforms = {
      uResolution: isoUniforms.uResolution,
      uScale: isoUniforms.uScale,
      uPlaneScale: isoUniforms.uPlaneScale,
      uZScale: isoUniforms.uZScale,
      uYawCosSin: isoUniforms.uYawCosSin,
      uPitchSinCos: isoUniforms.uPitchSinCos,
      uSeamZ: isoRiemannFlatUniforms.uSeamZ,
      uHalfGap: isoRiemannFlatUniforms.uHalfGap,
      uSheetRole: { value: 1.0 },
      uOpacity: { value: 1.0 },
      uRimColor: { value: new THREE.Vector3() },
      uGlassBase: isoUniforms.uGlassBase,
      uCreaseColor: isoRiemannFlatUniforms.uCreaseColor,
      uLayer0: isoUniforms.uLayer0,
      uLayer1: isoUniforms.uLayer1,
    };
    const isoRiemannFoldMat = new THREE.ShaderMaterial({
      uniforms: isoRiemannFoldUniforms,
      vertexShader: CATASTROPHE_ISO_RIEMANN_VERTEX_SHADER,
      fragmentShader: CATASTROPHE_ISO_RIEMANN_FRAGMENT_SHADER,
      glslVersion: THREE.GLSL3,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const isoRiemannFoldMesh = new THREE.Mesh(isoRiemannGeo, isoRiemannFoldMat);
    isoRiemannFoldMesh.frustumCulled = false;
    isoRiemannFoldMesh.renderOrder = 2;
    isoRiemannFoldMesh.visible = false;
    isoScene.add(isoRiemannFoldMesh);

    const getIsoStackOptions = (): IsoStackOptions => ({
      spread: isoSpreadRef.current,
      pairVectors: isoPairVectorsRef.current,
      riemannFold: isoRiemannFoldRef.current,
      yawDeg: isoYawDegRef.current,
      pitchDeg: isoPitchDegRef.current,
      zoom: isoZoomRef.current,
    });

    const syncIsoSceneUniforms = (width: number, height: number) => {
      const gap = ISO_GAP_CSS_PX * renderer.getPixelRatio();
      const stackOpts = getIsoStackOptions();
      const metrics = computeIsoStackMetrics(width, height, gap, stackOpts);
      isoUniforms.uResolution.value.set(width, height);
      isoUniforms.uGap.value = metrics.gap * metrics.spread;
      isoUniforms.uScale.value = metrics.camera.edgeScale;
      isoUniforms.uPlaneScale.value = metrics.camera.planeScale;
      isoUniforms.uZScale.value = metrics.camera.zScale;
      isoUniforms.uYawCosSin.value.set(metrics.camera.yawCos, metrics.camera.yawSin);
      isoUniforms.uPitchSinCos.value.set(metrics.camera.pitchSin, metrics.camera.pitchCos);
      isoUniforms.uLayerMask.value = isoLayerVisibilityMask(isoLayerVisibleRef.current);
      const zArr = isoUniforms.uLayerZOff.value as number[];
      const opArr = isoUniforms.uLayerOpacity.value as number[];
      for (let i = 0; i < ISO_LAYERS.length; i++) {
        zArr[i] = metrics.zOffsets[i];
        opArr[i] = isoLayerOpacityRef.current[i] ?? 1.0;
      }
      const riemannOn = isoRiemannFoldRef.current;
      isoUniforms.uSkipBaseLayers.value = riemannOn ? 1 : 0;
      isoUpperQuad.visible = riemannOn;
      if (riemannOn) {
        const z0 = metrics.zOffsets[0];
        const z1 = metrics.zOffsets[1];
        isoRiemannFlatUniforms.uSeamZ.value = 0.5 * (z0 + z1);
        isoRiemannFlatUniforms.uHalfGap.value = 0.5 * (z1 - z0) * 1.15;
        isoRiemannFlatUniforms.uOpacity.value = opArr[0];
        isoRiemannFoldUniforms.uOpacity.value = opArr[1];
        const rims = isoUniforms.uRimColors.value as THREE.Vector3[];
        isoRiemannFlatUniforms.uRimColor.value.copy(rims[0]);
        isoRiemannFoldUniforms.uRimColor.value.copy(rims[1]);
        isoRiemannFlatUniforms.uCreaseColor.value.copy(rims[4]);
        isoRiemannFlatMesh.visible = isoLayerVisibleRef.current[0] !== false;
        isoRiemannFoldMesh.visible = isoLayerVisibleRef.current[1] !== false;
      } else {
        isoRiemannFlatMesh.visible = false;
        isoRiemannFoldMesh.visible = false;
      }
    };

    // Optional translucent 3D wireframe placement overlay + 3D rolling particle trails
    const overlayScene = new THREE.Scene();
    const overlayGroup = new THREE.Group();
    overlayScene.add(overlayGroup);
    const particleTrailsHandle = createWormholeParticleTrailsHandle();
    overlayScene.add(particleTrailsHandle.lines);

    const viewCamera = new THREE.PerspectiveCamera(60, 1, 0.01, 500);
    viewCamera.position.set(0, 0, -0.15);
    viewCamera.lookAt(0, 0, 3);

    const controls = new OrbitControls(viewCamera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.75;
    controls.zoomSpeed = 0.85;
    controls.panSpeed = 0.6;
    controls.minDistance = 0.02;
    controls.maxDistance = 80;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.target.set(0, 0, 3);
    controls.update();

    const onControlsStart = () => {
      if (isPlayingAnimRef.current) {
        isPlayingAnimRef.current = false;
        setIsPlayingAnim(false);
      }
      dirtyRef.current = true;
    };
    const onControlsChange = () => {
      dirtyRef.current = true;
    };
    const onCanvasTouchMove = (event: TouchEvent) => {
      event.preventDefault();
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);
    renderer.domElement.addEventListener('touchmove', onCanvasTouchMove, { passive: false });

    // Isolated 2D pan, zoom & particle fire/slingshot on the orthographic control plane
    let isPanningCatastrophe = false;
    let panPointerId = -1;
    let panStartX = 0;
    let panStartY = 0;
    let panDidMove = false;
    let panLastX = 0;
    let panLastY = 0;
    let panAnchorWorld: [number, number] | null = null;
    let isoOrbitState: {
      pointerId: number;
      button: number;
      altKey: boolean;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      didMove: boolean;
      lastReactSync: number;
    } | null = null;

    let hexDragState: {
      pointerId: number;
      mode: 'catastrophe' | 'explorer';
      offsetX: number;
      offsetY: number;
    } | null = null;
    let hoveredHex = false;
    let explorerClickStart: { pointerId: number; x: number; y: number } | null = null;

    let slingshotState: {
      pointerId: number;
      startWorldX: number;
      startWorldY: number;
      curWorldX: number;
      curWorldY: number;
      startClientX: number;
      startClientY: number;
      curClientX: number;
      curClientY: number;
    } | null = null;

    let brushStrokeState: {
      pointerId: number;
      lastWorldX: number;
      lastWorldY: number;
    } | null = null;
    let brushHoverWorld: [number, number] | null = null;
    let probeWorld: [number, number] | null = null;
    let probeSample: CatastropheProbeSample | null = null;
    let probePointerId = -1;

    let generatorDragState: {
      pointerId: number;
      generatorId: string;
      offsetX: number;
      offsetY: number;
    } | null = null;
    let hoveredGeneratorId: string | null = null;
    let equationDragState: {
      pointerId: number;
      equationId: string;
      offsetX: number;
      offsetY: number;
    } | null = null;
    let hoveredEquationId: string | null = null;
    let graphDragState: {
      pointerId: number;
      exprId: string;
      offsetX: number;
      offsetY: number;
    } | null = null;
    let pointDragState: {
      pointerId: number;
      exprId: string;
      tupleIndex: number;
      xTarget: DragTarget;
      yTarget: DragTarget;
    } | null = null;
    let hoveredGraphId: string | null = null;
    let hoveredKeyPoint: KeyPoint | null = null;

    let inverseLensDragPointerId = -1;

    const getIsoCpuMultiverse = (): CpuMultiverse => {
      const g = catastropheGraphRef.current;
      const cached = isoCpuMvCacheRef.current;
      if (cached && cached.graph === g) return cached.mv;
      const mv = compileCpuMultiverse(g);
      isoCpuMvCacheRef.current = { graph: g, mv };
      return mv;
    };

    const getIsoWorldBounds = (): { minX: number; maxX: number; minY: number; maxY: number } => {
      const w = Math.max(container.clientWidth || 1, 1);
      const h = Math.max(container.clientHeight || 1, 1);
      const aspect = w / h;
      const halfH = Math.max(orthoScaleRef.current, 0.25);
      const halfW = halfH * aspect;
      const [cx, cy] = controlCenterRef.current;
      return {
        minX: cx - halfW,
        maxX: cx + halfW,
        minY: cy - halfH,
        maxY: cy + halfH,
      };
    };

    const updateIsoRaySummaryIfChanged = (rayCount: number, branchCount: number) => {
      const prev = isoRaySummaryRef.current;
      if (prev.rayCount !== rayCount || prev.branchCount !== branchCount) {
        const next = { rayCount, branchCount };
        isoRaySummaryRef.current = next;
        setIsoRaySummary(next);
      }
    };

    const recomputeIsoRays = () => {
      if (
        appModeRef.current !== 'catastrophe' ||
        !catastropheIsoRef.current ||
        metricStateRef.current.solverMode !== 'sdf'
      ) {
        isoActiveRaysRef.current = [];
        updateIsoRaySummaryIfChanged(0, 0);
        return;
      }
      const mv = getIsoCpuMultiverse();
      const mode = isoRayModeRef.current;

      if (isoPlumbPinnedXYRef.current) {
        const [px, py] = isoPlumbPinnedXYRef.current;
        isoPlumbProbeRef.current = samplePlumbLineProbe(mv, px, py);
      }

      if (mode === 'forward') {
        const sel = isoRaySelectionRef.current;
        if (sel && sel.kind === 'forward') {
          const bundleHalfSpan = Math.max(0.035, orthoScaleRef.current * 0.024);
          const rays = traceForwardBundle(
            mv,
            sel.startXY[0],
            sel.startXY[1],
            isoForwardBundle3x3Ref.current,
            bundleHalfSpan
          );
          isoActiveRaysRef.current = rays;
          updateIsoRaySummaryIfChanged(rays.length, 1);
        } else {
          isoActiveRaysRef.current = [];
          updateIsoRaySummaryIfChanged(0, 0);
        }
        return;
      }

      if (mode === 'inverse') {
        const sel = isoRaySelectionRef.current;
        if (sel && sel.kind === 'inverse') {
          const bounds = getIsoWorldBounds();
          const g = catastropheGraphRef.current;
          const mouthSig = g.wormholes
            .map(
              (m) =>
                `${m.id}:${m.radius.toFixed(4)}:${m.mouthA.position[0].toFixed(4)},${m.mouthA.position[1].toFixed(4)},${m.mouthA.position[2].toFixed(4)}:${m.gravityRatio.toFixed(4)}:${m.scale[0].toFixed(3)},${m.scale[1].toFixed(3)},${m.scale[2].toFixed(3)}:${m.shape}`
            )
            .join('|');
          const key = `${bounds.minX.toFixed(3)}:${bounds.maxX.toFixed(3)}:${bounds.minY.toFixed(3)}:${bounds.maxY.toFixed(3)}:${mouthSig}`;
          let grid: PreimageLookupGrid;
          if (isoPreimageCacheRef.current && isoPreimageCacheRef.current.key === key) {
            grid = isoPreimageCacheRef.current.grid;
          } else {
            grid = buildPreimageLookupGrid(mv, bounds, 128);
            isoPreimageCacheRef.current = { key, grid };
          }
          const res = queryPreimageArea(
            mv,
            grid,
            sel.targetXY,
            isoInverseRadiusRef.current,
            {
              maxRays: 28,
              creaseQuery: sel.layerIndex === 4,
            }
          );
          isoActiveRaysRef.current = res.rays;
          updateIsoRaySummaryIfChanged(res.rays.length, res.branchCount);
        } else {
          isoActiveRaysRef.current = [];
          updateIsoRaySummaryIfChanged(0, 0);
        }
        return;
      }

      // Ray Curtain mode
      const bounds = getIsoWorldBounds();
      const axis = isoCurtainAxisRef.current;
      const minCoord = axis === 'x' ? bounds.minX : bounds.minY;
      const maxCoord = axis === 'x' ? bounds.maxX : bounds.maxY;
      const perpSpan = axis === 'x' ? bounds.maxY - bounds.minY : bounds.maxX - bounds.minX;
      const pad = (maxCoord - minCoord) * 0.06;
      const rowSpacing = Math.max(0.18, Math.min(0.65, perpSpan / 11));
      const rays = traceRayCurtain(
        mv,
        axis,
        isoCurtainSliceRef.current,
        minCoord + pad,
        maxCoord - pad,
        isoCurtainRayCountRef.current,
        undefined,
        isoCurtainWidthRef.current,
        rowSpacing
      );
      isoActiveRaysRef.current = rays;
      updateIsoRaySummaryIfChanged(rays.length, isoCurtainWidthRef.current);
    };

    const clientToControlWorldWithLayer = (
      clientX: number,
      clientY: number
    ): { world: [number, number]; layerIndex: number } | null => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(rect.width, 1);
      const h = Math.max(rect.height, 1);
      let lx = clientX - rect.left;
      let ly = clientY - rect.top;
      let layerIndex = 0;
      if (catastropheIsoRef.current && appModeRef.current === 'catastrophe') {
        const hit = isometricSourcePixel(
          lx,
          ly,
          w,
          h,
          isoLayerVisibleRef.current,
          getIsoStackOptions()
        );
        if (!hit) return null;
        lx = hit.x;
        ly = hit.yTop;
        layerIndex = hit.layerIndex;
      }
      const world = screenToControlProjected(
        lx,
        ly,
        w,
        h,
        controlCenterRef.current,
        orthoScaleRef.current,
        evaluatedViewProjRef.current.inv
      );
      if (!world) return null;
      return {
        world,
        layerIndex,
      };
    };

    const clientToControlWorld = (clientX: number, clientY: number): [number, number] | null => {
      const hit = clientToControlWorldWithLayer(clientX, clientY);
      return hit ? hit.world : null;
    };

    const hitTestGenerator = (clientX: number, clientY: number): WormholeEdge | null => {
      if (catastropheIsoRef.current && appModeRef.current === 'catastrophe') {
        const world = clientToControlWorld(clientX, clientY);
        if (!world) return null;
        const [wx, wy] = world;
        const gens = catastropheGraphRef.current.wormholes;
        let bestGen: WormholeEdge | null = null;
        let bestDist = Infinity;
        for (let i = 0; i < gens.length; i++) {
          const gen = gens[i];
          const dist = Math.hypot(wx - gen.mouthA.position[0], wy - gen.mouthA.position[1]);
          const hitR = Math.max(0.45, gen.radius * Math.max(gen.scale[0], gen.scale[1]) * 0.7);
          if (dist <= hitR && dist < bestDist) {
            bestDist = dist;
            bestGen = gen;
          }
        }
        return bestGen;
      }

      const rect = container.getBoundingClientRect();
      const w = Math.max(rect.width, 1);
      const h = Math.max(rect.height, 1);
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;
      const scale = orthoScaleRef.current;
      const center = controlCenterRef.current;
      const viewProj = evaluatedViewProjRef.current.mat;
      const pxPerUnit = (h * 0.5) / Math.max(scale, 1e-4);

      const gens = catastropheGraphRef.current.wormholes;
      let bestGen: WormholeEdge | null = null;
      let bestScore = Infinity;

      for (let i = 0; i < gens.length; i++) {
        const gen = gens[i];
        const pt = controlToScreenProjected(
          gen.mouthA.position[0],
          gen.mouthA.position[1],
          w,
          h,
          center,
          scale,
          viewProj
        );
        if (!pt) continue;
        const [gx, gy] = pt;
        const dPx = Math.hypot(lx - gx, ly - gy);
        const footprintR = gen.radius * Math.max(gen.scale[0], gen.scale[1]) * 0.52 * pxPerUnit;
        const hitR = Math.max(18, Math.min(40, footprintR));
        const inLabelBox =
          Math.abs(lx - gx) <= 44 && ly >= gy + 4 && ly <= gy + 26;

        if (dPx <= hitR || inLabelBox) {
          const score =
            (dPx <= hitR ? dPx : dPx * 0.85) -
            (gen.id === selectedGeneratorIdRef.current ? 4 : 0);
          if (score < bestScore) {
            bestScore = score;
            bestGen = gen;
          }
        }
      }
      return bestGen;
    };

    const hitTestEquation = (clientX: number, clientY: number): PlacedMatrixEquation | null => {
      if (catastropheIsoRef.current || matrixEquationsRef.current.length === 0) return null;
      const rect = container.getBoundingClientRect();
      const w = Math.max(rect.width, 1);
      const h = Math.max(rect.height, 1);
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;
      return hitTestEquationOrigin(
        lx,
        ly,
        matrixEquationsRef.current,
        selectedEquationIdRef.current,
        w,
        h,
        controlCenterRef.current,
        orthoScaleRef.current,
        evaluatedViewProjRef.current.mat,
        17
      );
    };

    const hitTestGraphExpr = (clientX: number, clientY: number): GraphExpression | null => {
      if (catastropheIsoRef.current || graphExpressionsRef.current.length === 0) return null;
      const rect = container.getBoundingClientRect();
      const w = Math.max(rect.width, 1);
      const h = Math.max(rect.height, 1);
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;
      return hitTestGraphExpressionOrigin(
        lx,
        ly,
        graphExpressionsRef.current,
        compiledGraphExpressionsRef.current,
        selectedGraphExpressionIdRef.current,
        w,
        h,
        controlCenterRef.current,
        orthoScaleRef.current,
        evaluatedViewProjRef.current.mat,
        16
      );
    };

    const getTelemetryHexScreenPos = (): [number, number] | null => {
      if (!mathHudOpenRef.current) return null;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      if (appModeRef.current === 'catastrophe') {
        if (catastropheIsoRef.current) return null;
        return controlToScreenProjected(
          telemetryWorldRef.current[0],
          telemetryWorldRef.current[1],
          w,
          h,
          controlCenterRef.current,
          Math.max(orthoScaleRef.current, 0.25),
          evaluatedViewProjRef.current.mat
        );
      }
      return [
        (telemetryNdcRef.current[0] * 0.5 + 0.5) * w,
        (0.5 - telemetryNdcRef.current[1] * 0.5) * h,
      ];
    };

    const hitTestTelemetryHex = (clientX: number, clientY: number): boolean => {
      const hexPos = getTelemetryHexScreenPos();
      if (!hexPos) return false;
      const rect = container.getBoundingClientRect();
      const lx = clientX - rect.left;
      const ly = clientY - rect.top;
      return Math.hypot(lx - hexPos[0], ly - hexPos[1]) <= 18;
    };

    const clientToExplorerNdc = (clientX: number, clientY: number): [number, number] | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      return [
        clamp(((clientX - rect.left) / rect.width) * 2 - 1, -0.98, 0.98),
        clamp(1 - ((clientY - rect.top) / rect.height) * 2, -0.98, 0.98),
      ];
    };

    const evaluateMathTelemetryAtCurrentHex = () => {
      if (!mathHudOpenRef.current) return;
      if (appModeRef.current === 'catastrophe') {
        const [wx, wy] = telemetryWorldRef.current;
        const baseSample: MathTelemetrySample =
          metricStateRef.current.solverMode === 'metric'
            ? evalMetricTelemetry(metricStateRef.current, wx, wy, axisDomainsRef.current)
            : evalSdfJacobianTelemetry(
                catastropheGraphRef.current,
                wx,
                wy,
                orthoScaleRef.current,
                axisDomainsRef.current,
                Math.min(stepsRef.current, 96),
                maxCrossingsRef.current
              );

        // Attach active/nearest visible placed 3×3 matrix equation sample if present
        const visibleEqs = matrixEquationsRef.current.filter((e) => e.visible);
        if (visibleEqs.length > 0) {
          let activeEq =
            visibleEqs.find((e) => e.id === selectedEquationIdRef.current) ?? null;
          if (!activeEq) {
            let bestDist = Infinity;
            for (const eq of visibleEqs) {
              const d = Math.hypot(wx - eq.origin[0], wy - eq.origin[1]);
              if (d < bestDist) {
                bestDist = d;
                activeEq = eq;
              }
            }
          }
          if (activeEq) {
            const compiled = compiledEquationsRef.current.get(activeEq.id);
            if (compiled && !compiled.hasErrors) {
              const lx = wx - activeEq.origin[0];
              const ly = wy - activeEq.origin[1];
              const eqSample = getAlgebraBackend(activeEq.algebra).evalSample(
                compiled,
                lx,
                ly,
                mathParamValuesRef.current,
                activeEq.layers.warpStrength
              );
              baseSample.matrixEquation = {
                name: activeEq.name,
                color: activeEq.color,
                localCoords: [lx, ly],
                vector: [eqSample.vx, eqSample.vy],
                homogeneousW: eqSample.w,
                originDistance: eqSample.originDistance,
                detJ: eqSample.detJ,
                warpDetJ: eqSample.warpDetJ,
              };
            }
          }
        }

        setMathTelemetry(baseSample);
        return;
      }
      const rect = renderer.domElement.getBoundingClientRect();
      const aspect = rect.height > 0 ? rect.width / rect.height : 16 / 9;
      const g = graphRef.current;
      const startU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const [ndcX, ndcY] = telemetryNdcRef.current;
      setMathTelemetry(
        evalExplorerRayTelemetry(
          g,
          startU,
          [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
          [
            viewCamera.quaternion.x,
            viewCamera.quaternion.y,
            viewCamera.quaternion.z,
            viewCamera.quaternion.w,
          ],
          ndcX,
          ndcY,
          aspect,
          Math.min(stepsRef.current, 96),
          maxCrossingsRef.current
        )
      );
    };

    const onCatastrophePointerDown = (event: PointerEvent) => {
      const isIsoCameraPointer =
        appModeRef.current === 'catastrophe' &&
        catastropheIsoRef.current &&
        (event.button === 1 || event.button === 2);
      if (isRenderingMovieRef.current || (event.button !== 0 && !isIsoCameraPointer)) return;

      // Priority 1: When Pinned, direct drag on the telemetry hexagon (works in Catastrophe Lab & 3D Explorer)
      if (mathCursorStickyRef.current && hitTestTelemetryHex(event.clientX, event.clientY)) {
        hoveredHex = true;
        if (appModeRef.current === 'catastrophe') {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (world) {
            hexDragState = {
              pointerId: event.pointerId,
              mode: 'catastrophe',
              offsetX: telemetryWorldRef.current[0] - world[0],
              offsetY: telemetryWorldRef.current[1] - world[1],
            };
          }
        } else {
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc) {
            hexDragState = {
              pointerId: event.pointerId,
              mode: 'explorer',
              offsetX: telemetryNdcRef.current[0] - ndc[0],
              offsetY: telemetryNdcRef.current[1] - ndc[1],
            };
          }
        }
        if (hexDragState) {
          event.stopImmediatePropagation();
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          particleOverlayDirtyRef.current = true;
          return;
        }
      }

      // Priority 2: Shift+Click anywhere explicitly pins & drags the telemetry hexagon in either mode
      if (mathHudOpenRef.current && event.shiftKey) {
        mathCursorStickyRef.current = true;
        setMathCursorSticky(true);
        if (appModeRef.current === 'catastrophe' && !catastropheIsoRef.current) {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (world) {
            telemetryWorldRef.current = [clamp(world[0], -16, 16), clamp(world[1], -16, 16)];
            hexDragState = {
              pointerId: event.pointerId,
              mode: 'catastrophe',
              offsetX: 0,
              offsetY: 0,
            };
            hoveredHex = true;
            event.stopImmediatePropagation();
            renderer.domElement.style.cursor = 'grabbing';
            renderer.domElement.setPointerCapture(event.pointerId);
            evaluateMathTelemetryAtCurrentHex();
            particleOverlayDirtyRef.current = true;
            return;
          }
        } else if (appModeRef.current !== 'catastrophe') {
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc) {
            telemetryNdcRef.current = ndc;
            hexDragState = {
              pointerId: event.pointerId,
              mode: 'explorer',
              offsetX: 0,
              offsetY: 0,
            };
            hoveredHex = true;
            event.stopImmediatePropagation();
            renderer.domElement.style.cursor = 'grabbing';
            renderer.domElement.setPointerCapture(event.pointerId);
            evaluateMathTelemetryAtCurrentHex();
            particleOverlayDirtyRef.current = true;
            return;
          }
        }
      }

      if (appModeRef.current !== 'catastrophe') {
        // In 3D Explorer: record pointer-down so a quick non-orbit tap places a 3D rolling
        // particle, selects a 3D mouth cage (when 3D Guides are on), or repositions the sticky hex.
        if (
          explorerPlaceParticlesRef.current ||
          (mathHudOpenRef.current && mathCursorStickyRef.current) ||
          showOverlay3dRef.current
        ) {
          explorerClickStart = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
        } else {
          explorerClickStart = null;
        }
        return;
      }

      const isSdfPipeline = metricStateRef.current.solverMode === 'sdf';

      // Isometric camera controls: Middle-drag or Alt+Left-drag orbits anywhere; Right-drag pans the sheet
      if (catastropheIsoRef.current) {
        if (event.button === 1 || (event.button === 0 && event.altKey)) {
          event.preventDefault();
          isoOrbitState = {
            pointerId: event.pointerId,
            button: event.button,
            altKey: event.altKey,
            startX: event.clientX,
            startY: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            didMove: false,
            lastReactSync: performance.now(),
          };
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          return;
        }
        if (event.button === 2) {
          event.preventDefault();
          panAnchorWorld = clientToControlWorld(event.clientX, event.clientY);
          if (!panAnchorWorld) return;
          isPanningCatastrophe = true;
          panPointerId = event.pointerId;
          panStartX = event.clientX;
          panStartY = event.clientY;
          panDidMove = false;
          panLastX = event.clientX;
          panLastY = event.clientY;
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          return;
        }
      }

      // Place Equation tool: click anywhere on the canvas to drop a new 3×3 matrix equation origin
      if (catastropheInteractionModeRef.current === 'place-equation') {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const wx = clamp(world[0], -14, 14);
        const wy = clamp(world[1], -14, 14);
        placeEquationAtRef.current(wx, wy);
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (isSdfPipeline && catastropheInteractionModeRef.current === 'probe') {
        probePointerId = event.pointerId;
        updateSheetProbe(event.clientX, event.clientY, true);
        renderer.domElement.setPointerCapture(event.pointerId);
        return;
      }

      if (isSdfPipeline && catastropheInteractionModeRef.current === 'brush') {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const [wx, wy] = world;
        brushHoverWorld = [wx, wy];
        brushStrokeState = {
          pointerId: event.pointerId,
          lastWorldX: wx,
          lastWorldY: wy,
        };
        if (isSolvingRef.current || solverSettlingRef.current) {
          isSolvingRef.current = false;
          solverRef.current = null;
          solverSettlingRef.current = false;
          solverSettleRemainingRef.current = 0;
          solverBestGraphRef.current = null;
          setIsSolving(false);
        }
        renderer.domElement.setPointerCapture(event.pointerId);
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (isSdfPipeline && catastropheInteractionModeRef.current === 'fire') {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const [wx, wy] = world;
        slingshotState = {
          pointerId: event.pointerId,
          startWorldX: wx,
          startWorldY: wy,
          curWorldX: wx,
          curWorldY: wy,
          startClientX: event.clientX,
          startClientY: event.clientY,
          curClientX: event.clientX,
          curClientY: event.clientY,
        };
        renderer.domElement.setPointerCapture(event.pointerId);
        particleOverlayDirtyRef.current = true;
        return;
      }

      // In Pan mode (both SDF & Metric): clicking a placed matrix equation or graph expression origin selects & drags it
      if (catastropheInteractionModeRef.current === 'pan') {
        const hitEq = hitTestEquation(event.clientX, event.clientY);
        if (hitEq) {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (!world) return;
          const [wx, wy] = world;
          selectedEquationIdRef.current = hitEq.id;
          setSelectedEquationId(hitEq.id);
          hoveredEquationId = hitEq.id;
          equationDragState = {
            pointerId: event.pointerId,
            equationId: hitEq.id,
            offsetX: hitEq.origin[0] - wx,
            offsetY: hitEq.origin[1] - wy,
          };
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          particleOverlayDirtyRef.current = true;
          return;
        }

        const rect = container.getBoundingClientRect();
        const hitPoint = hitTestGraphDraggablePoint(
          event.clientX - rect.left,
          event.clientY - rect.top,
          graphExpressionsRef.current,
          compiledGraphExpressionsRef.current,
          mathParamValuesRef.current,
          Math.max(rect.width, 1),
          Math.max(rect.height, 1),
          controlCenterRef.current,
          orthoScaleRef.current,
          evaluatedViewProjRef.current.mat,
          10
        );
        if (hitPoint) {
          selectedGraphExpressionIdRef.current = hitPoint.expr.id;
          setSelectedGraphExpressionId(hitPoint.expr.id);
          pointDragState = {
            pointerId: event.pointerId,
            exprId: hitPoint.expr.id,
            tupleIndex: hitPoint.tupleIndex,
            xTarget: hitPoint.xTarget,
            yTarget: hitPoint.yTarget,
          };
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          particleOverlayDirtyRef.current = true;
          return;
        }

        const hitGraph = hitTestGraphExpr(event.clientX, event.clientY);
        if (hitGraph) {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (!world) return;
          const [wx, wy] = world;
          const ox = hitGraph.origin?.[0] ?? 0;
          const oy = hitGraph.origin?.[1] ?? 0;
          selectedGraphExpressionIdRef.current = hitGraph.id;
          setSelectedGraphExpressionId(hitGraph.id);
          hoveredGraphId = hitGraph.id;
          graphDragState = {
            pointerId: event.pointerId,
            exprId: hitGraph.id,
            offsetX: ox - wx,
            offsetY: oy - wy,
          };
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          particleOverlayDirtyRef.current = true;
          return;
        }
      }

      // In SDF Pan mode: clicking a fold generator handle selects & drags it directly
      if (isSdfPipeline) {
        const hitGen = hitTestGenerator(event.clientX, event.clientY);
        if (hitGen) {
          if (isSolvingRef.current || solverSettlingRef.current) {
            isSolvingRef.current = false;
            solverRef.current = null;
            solverSettlingRef.current = false;
            solverSettleRemainingRef.current = 0;
            solverBestGraphRef.current = null;
            setIsSolving(false);
          }
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (!world) return;
          const [wx, wy] = world;
          selectedGeneratorIdRef.current = hitGen.id;
          setSelectedGeneratorId(hitGen.id);
          hoveredGeneratorId = hitGen.id;
          generatorDragState = {
            pointerId: event.pointerId,
            generatorId: hitGen.id,
            offsetX: hitGen.mouthA.position[0] - wx,
            offsetY: hitGen.mouthA.position[1] - wy,
          };
          renderer.domElement.style.cursor = 'grabbing';
          renderer.domElement.setPointerCapture(event.pointerId);
          particleOverlayDirtyRef.current = true;
          return;
        }
      }

      // Isometric Inverse (Area) mode: click & drag circular selection lens directly on any sheet
      if (
        catastropheIsoRef.current &&
        metricStateRef.current.solverMode === 'sdf' &&
        isoRayModeRef.current === 'inverse' &&
        event.button === 0 &&
        !event.shiftKey
      ) {
        const hit = clientToControlWorldWithLayer(event.clientX, event.clientY);
        if (hit) {
          inverseLensDragPointerId = event.pointerId;
          renderer.domElement.setPointerCapture(event.pointerId);
          isoRaySelectionRef.current = {
            kind: 'inverse',
            targetXY: [hit.world[0], hit.world[1]],
            layerIndex: hit.layerIndex,
          };
          isoPulseStartSecRef.current = performance.now() * 0.001;
          isoPlumbProbeRef.current = samplePlumbLineProbe(
            getIsoCpuMultiverse(),
            hit.world[0],
            hit.world[1]
          );
          isoRayDirtyRef.current = true;
          particleOverlayDirtyRef.current = true;
          sampleCatastropheMathTelemetry(hit.world[0], hit.world[1], performance.now(), true);
          return;
        }
      }

      // In Isometric view: Left-drag orbits the 3D stack (a short click still traces rays on release),
      // while Shift+Left-drag (or Right-drag above) pans the underlying sheet coordinates.
      if (catastropheIsoRef.current && event.button === 0 && !event.shiftKey) {
        isoOrbitState = {
          pointerId: event.pointerId,
          button: event.button,
          altKey: event.altKey,
          startX: event.clientX,
          startY: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
          didMove: false,
          lastReactSync: performance.now(),
        };
        renderer.domElement.setPointerCapture(event.pointerId);
        return;
      }

      panAnchorWorld = clientToControlWorld(event.clientX, event.clientY);
      if (catastropheIsoRef.current && !panAnchorWorld) return;
      isPanningCatastrophe = true;
      panPointerId = event.pointerId;
      panStartX = event.clientX;
      panStartY = event.clientY;
      panDidMove = false;
      panLastX = event.clientX;
      panLastY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
    };

    let pointerHoveringCatastrophe = false;
    let lastCatastropheHudUpdate = 0;
    let lastMathHudUpdate = 0;

    const sampleCatastropheMathTelemetry = (
      wx: number,
      wy: number,
      now: number,
      allowMoveCursor: boolean = true
    ) => {
      if (!mathHudOpenRef.current) return;
      if (allowMoveCursor && !mathCursorStickyRef.current) {
        telemetryWorldRef.current = [wx, wy];
        particleOverlayDirtyRef.current = true;
      }
      if (now - lastMathHudUpdate < 50) return;
      lastMathHudUpdate = now;
      evaluateMathTelemetryAtCurrentHex();
    };

    const updateSheetProbe = (clientX: number, clientY: number, force: boolean) => {
      const world = clientToControlWorld(clientX, clientY);
      if (!world) return;
      const [wx, wy] = world;
      probeWorld = [wx, wy];
      probeSample = sampleCatastropheProbe(catastropheGraphRef.current, wx, wy);
      particleOverlayDirtyRef.current = true;
      const now = performance.now();
      if (force || now - lastCatastropheHudUpdate >= 32) {
        lastCatastropheHudUpdate = now;
        setCatastropheProbe(probeSample);
      }
      sampleCatastropheMathTelemetry(wx, wy, now, !mathCursorStickyRef.current);
    };

    const onCatastrophePointerMove = (event: PointerEvent) => {
      if (isRenderingMovieRef.current) return;

      // Active drag of the sticky telemetry hexagon
      if (hexDragState && event.pointerId === hexDragState.pointerId) {
        const now = performance.now();
        if (hexDragState.mode === 'catastrophe') {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (world) {
            telemetryWorldRef.current = [
              clamp(world[0] + hexDragState.offsetX, -16, 16),
              clamp(world[1] + hexDragState.offsetY, -16, 16),
            ];
            particleOverlayDirtyRef.current = true;
            if (now - lastMathHudUpdate >= 35) {
              lastMathHudUpdate = now;
              evaluateMathTelemetryAtCurrentHex();
            }
          }
        } else {
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc) {
            telemetryNdcRef.current = [
              clamp(ndc[0] + hexDragState.offsetX, -0.98, 0.98),
              clamp(ndc[1] + hexDragState.offsetY, -0.98, 0.98),
            ];
            particleOverlayDirtyRef.current = true;
            if (now - lastMathHudUpdate >= 45) {
              lastMathHudUpdate = now;
              evaluateMathTelemetryAtCurrentHex();
            }
          }
        }
        return;
      }

      // 3D Wormhole Explorer: hover highlight when Pinned, or live-follow when Unpinned
      if (appModeRef.current !== 'catastrophe') {
        if (!mathHudOpenRef.current) return;
        if (mathCursorStickyRef.current) {
          const overHex = hitTestTelemetryHex(event.clientX, event.clientY);
          if (overHex !== hoveredHex) {
            hoveredHex = overHex;
            renderer.domElement.style.cursor = overHex ? 'grab' : '';
            particleOverlayDirtyRef.current = true;
          }
        } else {
          if (hoveredHex) {
            hoveredHex = false;
            renderer.domElement.style.cursor = '';
          }
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc) {
            telemetryNdcRef.current = ndc;
            particleOverlayDirtyRef.current = true;
            const now = performance.now();
            if (now - lastMathHudUpdate >= 50) {
              lastMathHudUpdate = now;
              evaluateMathTelemetryAtCurrentHex();
            }
          }
        }
        return;
      }

      pointerHoveringCatastrophe = true;
      const isSdfPipeline = metricStateRef.current.solverMode === 'sdf';

      if (isSdfPipeline && catastropheInteractionModeRef.current === 'probe') {
        if (hoveredGeneratorId !== null) {
          hoveredGeneratorId = null;
          renderer.domElement.style.cursor = '';
        }
        updateSheetProbe(event.clientX, event.clientY, false);
        return;
      }

      if (isSdfPipeline && catastropheInteractionModeRef.current === 'brush') {
        if (hoveredGeneratorId !== null) {
          hoveredGeneratorId = null;
          renderer.domElement.style.cursor = '';
        }
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const [wx, wy] = world;
        brushHoverWorld = [wx, wy];
        if (brushStrokeState && event.pointerId === brushStrokeState.pointerId) {
          const touched = groomTargetVectorGrid(
            targetGridRef.current,
            brushStrokeState.lastWorldX,
            brushStrokeState.lastWorldY,
            wx,
            wy,
            brushRadiusRef.current,
            brushStrengthRef.current,
            brushFalloffRef.current
          );
          if (touched > 0) {
            brushStrokeState.lastWorldX = wx;
            brushStrokeState.lastWorldY = wy;
            targetGridVersionRef.current += 1;
            setPaintedCellCount(countPaintedCells(targetGridRef.current));
            setExcludedPaintedCellCount(countExcludedPaintedCells(targetGridRef.current));
          }
        }
        particleOverlayDirtyRef.current = true;
        const now = performance.now();
        if (now - lastCatastropheHudUpdate >= 40) {
          lastCatastropheHudUpdate = now;
          const field = evalCatastropheField2D(catastropheGraphRef.current, 0, wx, wy);
          setCatastropheReadout({
            source: 'hover',
            worldX: wx,
            worldY: wy,
            driftX: field.ax,
            driftY: field.ay,
          });
        }
        sampleCatastropheMathTelemetry(wx, wy, now, !mathCursorStickyRef.current);
        return;
      }

      if (brushHoverWorld !== null) {
        brushHoverWorld = null;
        particleOverlayDirtyRef.current = true;
      }

      if (equationDragState && event.pointerId === equationDragState.pointerId) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const nx = clamp(world[0] + equationDragState.offsetX, -14, 14);
        const ny = clamp(world[1] + equationDragState.offsetY, -14, 14);
        updateEquationOriginRef.current(equationDragState.equationId, nx, ny);
        particleOverlayDirtyRef.current = true;
        const now = performance.now();
        sampleCatastropheMathTelemetry(nx, ny, now, false);
        return;
      }

      if (pointDragState && event.pointerId === pointDragState.pointerId) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const expr = graphExpressionsRef.current.find((e) => e.id === pointDragState!.exprId);
        if (!expr) return;
        const ox = expr.origin?.[0] ?? 0;
        const oy = expr.origin?.[1] ?? 0;
        const localX = world[0] - ox;
        const localY = world[1] - oy;
        const definedNames = new Set<string>();
        for (const row of graphExpressionsRef.current) {
          if (compiledGraphExpressionsRef.current.get(row.id)?.kind !== 'definition') continue;
          const eq = row.source.indexOf('=');
          if (eq < 0) continue;
          const lhs = row.source.slice(0, eq).trim();
          const fn = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(lhs);
          if (fn) definedNames.add(fn[1]);
          else if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(lhs)) definedNames.add(lhs);
        }
        const liveTargets = dragTargetsFromSource(expr.source, definedNames);
        const xTarget = liveTargets[pointDragState.tupleIndex * 2] ?? pointDragState.xTarget;
        const yTarget = liveTargets[pointDragState.tupleIndex * 2 + 1] ?? pointDragState.yTarget;
        const applyTarget = (target: DragTarget, value: number, source: string): string => {
          if (target.kind === 'literal') {
            return rewriteLiteralInSource(source, target.start, target.end, value);
          }
          if (target.kind === 'symbol') {
            setMathParameters((prev) =>
              prev.map((p) => {
                if (p.name !== target.name) return p;
                const nextVal = clamp(value, p.min, p.max);
                return { ...p, value: nextVal };
              })
            );
          }
          return source;
        };
        let nextSource = expr.source;
        if (xTarget.kind === 'literal' && yTarget.kind === 'literal') {
          const first = xTarget.start <= yTarget.start ? xTarget : yTarget;
          const second = xTarget.start <= yTarget.start ? yTarget : xTarget;
          const firstVal = first === xTarget ? localX : localY;
          const secondVal = second === yTarget ? localY : localX;
          const rewrittenFirst = rewriteLiteralInSource(expr.source, first.start, first.end, firstVal);
          const delta = rewrittenFirst.length - expr.source.length;
          nextSource = rewriteLiteralInSource(
            rewrittenFirst,
            second.start + delta,
            second.end + delta,
            secondVal
          );
        } else {
          nextSource = applyTarget(xTarget, localX, nextSource);
          const afterX = dragTargetsFromSource(nextSource, definedNames);
          const liveY = afterX[pointDragState.tupleIndex * 2 + 1] ?? yTarget;
          nextSource = applyTarget(liveY, localY, nextSource);
        }
        if (nextSource !== expr.source) {
          setGraphExpressions((prev) => {
            const next = prev.map((row) => (row.id === expr.id ? { ...row, source: nextSource } : row));
            graphExpressionsRef.current = next;
            return next;
          });
        }
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (graphDragState && event.pointerId === graphDragState.pointerId) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const nx = clamp(world[0] + graphDragState.offsetX, -14, 14);
        const ny = clamp(world[1] + graphDragState.offsetY, -14, 14);
        updateGraphExpressionOriginRef.current(graphDragState.exprId, nx, ny);
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (isSdfPipeline && generatorDragState && event.pointerId === generatorDragState.pointerId) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const [wx, wy] = world;
        const nx = clamp(wx + generatorDragState.offsetX, -14, 14);
        const ny = clamp(wy + generatorDragState.offsetY, -14, 14);
        const dragId = generatorDragState.generatorId;
        const cur = catastropheGraphRef.current;
        const nextGraph: MultiverseGraph = {
          ...cur,
          wormholes: cur.wormholes.map((w) => {
            if (w.id !== dragId) return w;
            const nextPos: [number, number, number] = [nx, ny, w.mouthA.position[2]];
            return {
              ...w,
              mouthA: { ...w.mouthA, position: nextPos },
              mouthB: { ...w.mouthB, position: [...nextPos] },
            };
          }),
        };
        catastropheGraphRef.current = nextGraph;
        setCatastropheGraph(nextGraph);
        setCatastrophePreset('custom');
        dirtyRef.current = true;
        particleOverlayDirtyRef.current = true;

        const now = performance.now();
        if (now - lastCatastropheHudUpdate >= 32) {
          lastCatastropheHudUpdate = now;
          const field = evalCatastropheField2D(nextGraph, 0, nx, ny);
          setCatastropheReadout({
            source: 'hover',
            worldX: nx,
            worldY: ny,
            driftX: field.ax,
            driftY: field.ay,
          });
        }
        // Re-evaluate telemetry at the stuck hexagon as the generator deforms the field
        sampleCatastropheMathTelemetry(nx, ny, now, false);
        return;
      }

      if (isSdfPipeline && slingshotState && event.pointerId === slingshotState.pointerId) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (!world) return;
        const [wx, wy] = world;
        slingshotState.curWorldX = wx;
        slingshotState.curWorldY = wy;
        slingshotState.curClientX = event.clientX;
        slingshotState.curClientY = event.clientY;
        particleOverlayDirtyRef.current = true;
        const now = performance.now();
        if (now - lastCatastropheHudUpdate >= 32) {
          lastCatastropheHudUpdate = now;
          const vx = clamp((wx - slingshotState.startWorldX) * 2.4, -14, 14);
          const vy = clamp((wy - slingshotState.startWorldY) * 2.4, -14, 14);
          setCatastropheReadout({
            source: 'launch',
            worldX: slingshotState.startWorldX,
            worldY: slingshotState.startWorldY,
            driftX: vx,
            driftY: vy,
          });
        }
        return;
      }

      if (isoOrbitState && event.pointerId === isoOrbitState.pointerId) {
        const dxPx = event.clientX - isoOrbitState.lastX;
        const dyPx = event.clientY - isoOrbitState.lastY;
        isoOrbitState.lastX = event.clientX;
        isoOrbitState.lastY = event.clientY;
        if (
          !isoOrbitState.didMove &&
          Math.hypot(event.clientX - isoOrbitState.startX, event.clientY - isoOrbitState.startY) >=
            4
        ) {
          isoOrbitState.didMove = true;
          renderer.domElement.style.cursor = 'grabbing';
        }
        if (isoOrbitState.didMove) {
          const nextYaw = normalizeIsoYawDeg(isoYawDegRef.current + dxPx * 0.42);
          const nextPitch = clampIsoPitchDeg(isoPitchDegRef.current + dyPx * 0.35);
          isoYawDegRef.current = nextYaw;
          isoPitchDegRef.current = nextPitch;
          isoCompositeDirtyRef.current = true;
          particleOverlayDirtyRef.current = true;
          const now = performance.now();
          if (now - isoOrbitState.lastReactSync >= 30) {
            isoOrbitState.lastReactSync = now;
            setIsoYawDeg(nextYaw);
            setIsoPitchDeg(nextPitch);
          }
        }
        return;
      }

      if (isPanningCatastrophe && event.pointerId === panPointerId) {
        if (!panDidMove && Math.hypot(event.clientX - panStartX, event.clientY - panStartY) >= 5) {
          panDidMove = true;
        }
        let dx = 0;
        let dy = 0;
        if ((catastropheIsoRef.current || !isIdentityMat3(evaluatedViewProjRef.current.mat)) && panAnchorWorld) {
          const world = clientToControlWorld(event.clientX, event.clientY);
          if (!world) return;
          dx = panAnchorWorld[0] - world[0];
          dy = panAnchorWorld[1] - world[1];
        } else {
          const height = Math.max(container.clientHeight, 1);
          const scalePerPx = (2 * orthoScaleRef.current) / height;
          dx = -(event.clientX - panLastX) * scalePerPx;
          dy = (event.clientY - panLastY) * scalePerPx;
          panLastX = event.clientX;
          panLastY = event.clientY;
        }
        if (panDidMove) {
          const nextCenter: [number, number] = [
            clamp(controlCenterRef.current[0] + dx, -16, 16),
            clamp(controlCenterRef.current[1] + dy, -16, 16),
          ];
          controlCenterRef.current = nextCenter;
          setControlCenter(nextCenter);
          dirtyRef.current = true;
          particleOverlayDirtyRef.current = true;
        }
        return;
      }

      const overHex =
        mathCursorStickyRef.current && hitTestTelemetryHex(event.clientX, event.clientY);
      if (overHex !== hoveredHex) {
        hoveredHex = overHex;
        particleOverlayDirtyRef.current = true;
      }

      if (overHex) {
        if (
          hoveredGeneratorId !== null ||
          hoveredEquationId !== null ||
          hoveredGraphId !== null
        ) {
          hoveredGeneratorId = null;
          hoveredEquationId = null;
          hoveredGraphId = null;
          particleOverlayDirtyRef.current = true;
        }
        renderer.domElement.style.cursor = 'grab';
      } else if (catastropheInteractionModeRef.current === 'pan') {
        const hitEq = hitTestEquation(event.clientX, event.clientY);
        const nextEqHoverId = hitEq?.id ?? null;
        const hitGraph = !hitEq ? hitTestGraphExpr(event.clientX, event.clientY) : null;
        const nextGraphHoverId = hitGraph?.id ?? null;
        const hoverRect = container.getBoundingClientRect();
        const nextKeyHover = hitTestGraphKeyPoint(
          event.clientX - hoverRect.left,
          event.clientY - hoverRect.top,
          equationRenderCacheRef.current.keyPoints?.points ?? [],
          Math.max(hoverRect.width, 1),
          Math.max(hoverRect.height, 1),
          controlCenterRef.current,
          orthoScaleRef.current,
          evaluatedViewProjRef.current.mat,
          8
        );
        if (nextKeyHover !== hoveredKeyPoint) {
          hoveredKeyPoint = nextKeyHover;
          particleOverlayDirtyRef.current = true;
        }
        const hitGen =
          !hitEq && !hitGraph && isSdfPipeline
            ? hitTestGenerator(event.clientX, event.clientY)
            : null;
        const nextGenHoverId = hitGen?.id ?? null;
        if (
          nextEqHoverId !== hoveredEquationId ||
          nextGraphHoverId !== hoveredGraphId ||
          nextGenHoverId !== hoveredGeneratorId
        ) {
          hoveredEquationId = nextEqHoverId;
          hoveredGraphId = nextGraphHoverId;
          hoveredGeneratorId = nextGenHoverId;
          renderer.domElement.style.cursor =
            nextEqHoverId || nextGraphHoverId || nextGenHoverId ? 'grab' : '';
          particleOverlayDirtyRef.current = true;
        } else if (
          !nextEqHoverId &&
          !nextGraphHoverId &&
          !nextGenHoverId &&
          renderer.domElement.style.cursor === 'grab'
        ) {
          renderer.domElement.style.cursor = '';
        }
      } else {
        if (
          hoveredGeneratorId !== null ||
          hoveredEquationId !== null ||
          hoveredGraphId !== null
        ) {
          hoveredGeneratorId = null;
          hoveredEquationId = null;
          hoveredGraphId = null;
          particleOverlayDirtyRef.current = true;
        }
        if (renderer.domElement.style.cursor === 'grab') {
          renderer.domElement.style.cursor = '';
        }
      }

      if (inverseLensDragPointerId === event.pointerId) {
        const hit = clientToControlWorldWithLayer(event.clientX, event.clientY);
        if (hit) {
          isoRaySelectionRef.current = {
            kind: 'inverse',
            targetXY: [hit.world[0], hit.world[1]],
            layerIndex: hit.layerIndex,
          };
          if (isoRayPinnedRef.current) {
            isoPlumbPinnedXYRef.current = [hit.world[0], hit.world[1]];
          }
          isoPlumbProbeRef.current = samplePlumbLineProbe(
            getIsoCpuMultiverse(),
            hit.world[0],
            hit.world[1]
          );
          isoRayDirtyRef.current = true;
          particleOverlayDirtyRef.current = true;
          sampleCatastropheMathTelemetry(hit.world[0], hit.world[1], performance.now(), true);
        }
        return;
      }

      const now = performance.now();
      const world = clientToControlWorld(event.clientX, event.clientY);
      if (!world) {
        if (
          catastropheIsoRef.current &&
          !isoRayPinnedRef.current &&
          isoPlumbProbeRef.current !== null
        ) {
          isoPlumbProbeRef.current = null;
          particleOverlayDirtyRef.current = true;
        }
        return;
      }
      const [wx, wy] = world;
      if (catastropheIsoRef.current && isSdfPipeline && !isoRayPinnedRef.current) {
        isoPlumbProbeRef.current = samplePlumbLineProbe(getIsoCpuMultiverse(), wx, wy);
        particleOverlayDirtyRef.current = true;
      }
      if (isSdfPipeline && now - lastCatastropheHudUpdate >= 36) {
        lastCatastropheHudUpdate = now;
        const field = evalCatastropheField2D(catastropheGraphRef.current, 0, wx, wy);
        setCatastropheReadout({
          source: 'hover',
          worldX: wx,
          worldY: wy,
          driftX: field.ax,
          driftY: field.ay,
        });
      }
      if (!mathCursorStickyRef.current) {
        sampleCatastropheMathTelemetry(wx, wy, now, true);
      }
    };

    const onCatastrophePointerLeave = () => {
      pointerHoveringCatastrophe = false;
      if (!isoRayPinnedRef.current && isoPlumbProbeRef.current !== null) {
        isoPlumbProbeRef.current = null;
        particleOverlayDirtyRef.current = true;
      }
      if (hoveredHex && !hexDragState) {
        hoveredHex = false;
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
      }
      if (brushHoverWorld !== null) {
        brushHoverWorld = null;
        particleOverlayDirtyRef.current = true;
      }
      if (hoveredEquationId !== null && !equationDragState) {
        hoveredEquationId = null;
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
      }
      if (hoveredGraphId !== null && !graphDragState) {
        hoveredGraphId = null;
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
      }
      if (hoveredGeneratorId !== null && !generatorDragState) {
        hoveredGeneratorId = null;
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
      }
      if (particlesRef.current.length === 0) {
        setCatastropheReadout(null);
      }
    };

    const onCatastrophePointerUp = (event: PointerEvent) => {
      if (hexDragState && event.pointerId === hexDragState.pointerId) {
        hexDragState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        hoveredHex =
          mathCursorStickyRef.current && hitTestTelemetryHex(event.clientX, event.clientY);
        renderer.domElement.style.cursor = hoveredHex ? 'grab' : '';
        evaluateMathTelemetryAtCurrentHex();
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (explorerClickStart && event.pointerId === explorerClickStart.pointerId) {
        const dist = Math.hypot(
          event.clientX - explorerClickStart.x,
          event.clientY - explorerClickStart.y
        );
        explorerClickStart = null;
        if (dist < 6 && appModeRef.current !== 'catastrophe') {
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc && explorerPlaceParticlesRef.current) {
            const aspect = (container.clientWidth || 1) / Math.max(container.clientHeight || 1, 1);
            const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(viewCamera.fov * 0.5));
            const rayVec = new THREE.Vector3(ndc[0] * aspect * tanHalfFov, ndc[1] * tanHalfFov, -1)
              .normalize()
              .applyQuaternion(viewCamera.quaternion);
            const g = graphRef.current;
            const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
            const ball = spawnExplorerParticle(
              g,
              safeU,
              [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
              [
                viewCamera.quaternion.x,
                viewCamera.quaternion.y,
                viewCamera.quaternion.z,
                viewCamera.quaternion.w,
              ],
              {
                speed: explorerThrowSpeedRef.current,
                radius: explorerBallRadiusRef.current,
                aimMode: explorerParticleAimModeRef.current,
                rayDirWorld: [rayVec.x, rayVec.y, rayVec.z],
              }
            );
            const list = explorerParticlesRef.current;
            list.push(ball);
            if (list.length > MAX_EXPLORER_PARTICLES) {
              list.splice(0, list.length - MAX_EXPLORER_PARTICLES);
            }
            setExplorerParticleCount(list.length);
            dirtyRef.current = true;
            return;
          }
          if (ndc && showOverlay3dRef.current) {
            const g = graphRef.current;
            const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
            const hit = pickMouthCageFromNdc(ndc[0], ndc[1], viewCamera, g, safeU);
            if (hit) {
              setWorkspaceSelection({ type: 'mouth', id: hit.wormholeId, end: hit.end });
              overlayDirtyRef.current = true;
              dirtyRef.current = true;
              return;
            }
          }
          if (ndc && mathHudOpenRef.current && mathCursorStickyRef.current) {
            telemetryNdcRef.current = ndc;
            evaluateMathTelemetryAtCurrentHex();
            particleOverlayDirtyRef.current = true;
          }
        }
        return;
      }

      if (probePointerId === event.pointerId) {
        probePointerId = -1;
        updateSheetProbe(event.clientX, event.clientY, true);
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        return;
      }

      if (equationDragState && event.pointerId === equationDragState.pointerId) {
        equationDragState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        const stillHoverEq = hitTestEquation(event.clientX, event.clientY);
        hoveredEquationId = stillHoverEq?.id ?? null;
        renderer.domElement.style.cursor = stillHoverEq ? 'grab' : '';
        evaluateMathTelemetryAtCurrentHex();
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (pointDragState && event.pointerId === pointDragState.pointerId) {
        pointDragState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (graphDragState && event.pointerId === graphDragState.pointerId) {
        graphDragState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        const stillHoverGraph = hitTestGraphExpr(event.clientX, event.clientY);
        hoveredGraphId = stillHoverGraph?.id ?? null;
        renderer.domElement.style.cursor = stillHoverGraph ? 'grab' : '';
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (generatorDragState && event.pointerId === generatorDragState.pointerId) {
        generatorDragState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        const stillHover = hitTestGenerator(event.clientX, event.clientY);
        hoveredGeneratorId = stillHover?.id ?? null;
        renderer.domElement.style.cursor = stillHover ? 'grab' : '';
        evaluateMathTelemetryAtCurrentHex();
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (brushStrokeState && event.pointerId === brushStrokeState.pointerId) {
        brushStrokeState = null;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        particleOverlayDirtyRef.current = true;
        return;
      }

      if (slingshotState && event.pointerId === slingshotState.pointerId) {
        const dragPx = Math.hypot(
          slingshotState.curClientX - slingshotState.startClientX,
          slingshotState.curClientY - slingshotState.startClientY
        );
        let vx = 0;
        let vy = 0;
        if (dragPx >= 6) {
          const launchGain = 2.4;
          vx = clamp((slingshotState.curWorldX - slingshotState.startWorldX) * launchGain, -14, 14);
          vy = clamp((slingshotState.curWorldY - slingshotState.startWorldY) * launchGain, -14, 14);
        }
        const spawned = createParticle(
          slingshotState.startWorldX,
          slingshotState.startWorldY,
          vx,
          vy,
          0
        );
        const list = particlesRef.current;
        list.push(spawned);
        if (list.length > MAX_CATASTROPHE_PARTICLES) {
          list.splice(0, list.length - MAX_CATASTROPHE_PARTICLES);
        }
        setParticleCount(list.length);
        slingshotState = null;
        particleOverlayDirtyRef.current = true;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        return;
      }

      if (inverseLensDragPointerId === event.pointerId) {
        inverseLensDragPointerId = -1;
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        return;
      }

      if (isoOrbitState && event.pointerId === isoOrbitState.pointerId) {
        const finished = isoOrbitState;
        isoOrbitState = null;
        renderer.domElement.style.cursor = '';
        if (renderer.domElement.hasPointerCapture(event.pointerId)) {
          renderer.domElement.releasePointerCapture(event.pointerId);
        }
        if (finished.didMove) {
          setIsoYawDeg(isoYawDegRef.current);
          setIsoPitchDeg(isoPitchDegRef.current);
          return;
        }
        if (
          finished.button === 0 &&
          !finished.altKey &&
          catastropheIsoRef.current &&
          metricStateRef.current.solverMode === 'sdf'
        ) {
          const hit = clientToControlWorldWithLayer(event.clientX, event.clientY);
          if (hit) {
            let [wx, wy] = hit.world;
            if (isoRayModeRef.current === 'forward') {
              if (isoForwardGridSnapRef.current) {
                const step = 1 / Math.max(1, controlGridDensityRef.current);
                wx = Math.round(wx / step) * step;
                wy = Math.round(wy / step) * step;
              }
              isoRaySelectionRef.current = { kind: 'forward', startXY: [wx, wy] };
              isoRayDirtyRef.current = true;
            } else if (isoRayModeRef.current === 'curtain') {
              const slicePos = isoCurtainAxisRef.current === 'x' ? wy : wx;
              isoCurtainSliceRef.current = slicePos;
              setIsoCurtainSlice(slicePos);
              isoRayDirtyRef.current = true;
            }
            if (event.shiftKey) {
              isoRayPinnedRef.current = true;
              setIsoRayPinned(true);
              isoPlumbPinnedXYRef.current = [wx, wy];
            }
            isoPlumbProbeRef.current = samplePlumbLineProbe(getIsoCpuMultiverse(), wx, wy);
            sampleCatastropheMathTelemetry(wx, wy, performance.now(), true);
            particleOverlayDirtyRef.current = true;
          }
        }
        return;
      }

      if (!isPanningCatastrophe || event.pointerId !== panPointerId) return;
      const wasClick = !panDidMove;
      isPanningCatastrophe = false;
      panPointerId = -1;
      renderer.domElement.style.cursor = '';
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
      }

      // Isometric 3D Ray Trajectory Inspector click handling (Forward / Inverse / Ray Curtain + Shift+Click Pin)
      if (wasClick && catastropheIsoRef.current && metricStateRef.current.solverMode === 'sdf') {
        const hit = clientToControlWorldWithLayer(event.clientX, event.clientY);
        if (hit) {
          let [wx, wy] = hit.world;
          if (isoRayModeRef.current === 'forward') {
            if (isoForwardGridSnapRef.current) {
              const step = 1 / Math.max(1, controlGridDensityRef.current);
              wx = Math.round(wx / step) * step;
              wy = Math.round(wy / step) * step;
            }
            isoRaySelectionRef.current = { kind: 'forward', startXY: [wx, wy] };
            isoRayDirtyRef.current = true;
          } else if (isoRayModeRef.current === 'inverse') {
            isoRaySelectionRef.current = {
              kind: 'inverse',
              targetXY: [wx, wy],
              layerIndex: hit.layerIndex,
            };
            isoPulseStartSecRef.current = performance.now() * 0.001;
            isoRayDirtyRef.current = true;
          } else if (isoRayModeRef.current === 'curtain') {
            const slicePos = isoCurtainAxisRef.current === 'x' ? wy : wx;
            isoCurtainSliceRef.current = slicePos;
            setIsoCurtainSlice(slicePos);
            isoRayDirtyRef.current = true;
          }
          if (event.shiftKey) {
            isoRayPinnedRef.current = true;
            setIsoRayPinned(true);
            isoPlumbPinnedXYRef.current = [wx, wy];
          }
          isoPlumbProbeRef.current = samplePlumbLineProbe(getIsoCpuMultiverse(), wx, wy);
          sampleCatastropheMathTelemetry(wx, wy, performance.now(), true);
          particleOverlayDirtyRef.current = true;
        }
        return;
      }

      // When Pinned: a quick click without panning moves the pinned telemetry hexagon right there
      if (
        wasClick &&
        mathHudOpenRef.current &&
        mathCursorStickyRef.current &&
        !catastropheIsoRef.current
      ) {
        const world = clientToControlWorld(event.clientX, event.clientY);
        if (world) {
          telemetryWorldRef.current = [clamp(world[0], -16, 16), clamp(world[1], -16, 16)];
          evaluateMathTelemetryAtCurrentHex();
          particleOverlayDirtyRef.current = true;
        }
      }
    };

    const onCatastropheContextMenu = (event: MouseEvent) => {
      if (appModeRef.current === 'catastrophe' && catastropheIsoRef.current) {
        event.preventDefault();
      }
    };

    const onCatastropheDoubleClick = (event: MouseEvent) => {
      if (
        appModeRef.current !== 'catastrophe' ||
        !catastropheIsoRef.current ||
        isRenderingMovieRef.current
      ) {
        return;
      }
      // Double-click empty background outside the glass sheets to reset isometric rotation & zoom
      if (clientToControlWorld(event.clientX, event.clientY) !== null) return;
      isoYawDegRef.current = ISO_DEFAULT_YAW_DEG;
      isoPitchDegRef.current = ISO_DEFAULT_PITCH_DEG;
      isoZoomRef.current = ISO_DEFAULT_ZOOM;
      setIsoYawDeg(ISO_DEFAULT_YAW_DEG);
      setIsoPitchDeg(ISO_DEFAULT_PITCH_DEG);
      setIsoZoom(ISO_DEFAULT_ZOOM);
      isoCompositeDirtyRef.current = true;
      particleOverlayDirtyRef.current = true;
    };

    const onCatastropheWheel = (event: WheelEvent) => {
      if (appModeRef.current !== 'catastrophe' || isRenderingMovieRef.current) return;
      event.preventDefault();

      // In SDF Brush Field mode: Scroll adjusts Radius, Shift+Scroll adjusts Strength, Ctrl/Cmd+Scroll zooms viewport
      if (
        metricStateRef.current.solverMode === 'sdf' &&
        catastropheInteractionModeRef.current === 'brush' &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        const hover = clientToControlWorld(event.clientX, event.clientY);
        if (hover) brushHoverWorld = hover;
        const rawDelta =
          Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (event.shiftKey) {
          const nextStrength = clamp(brushStrengthRef.current - rawDelta * 0.0006, 0.1, 1.0);
          brushStrengthRef.current = nextStrength;
          setBrushStrength(nextStrength);
        } else {
          const nextRadius = clamp(
            brushRadiusRef.current * Math.exp(-rawDelta * 0.0012),
            0.5,
            3.0
          );
          brushRadiusRef.current = nextRadius;
          setBrushRadius(nextRadius);
        }
        particleOverlayDirtyRef.current = true;
        return;
      }

      // In Isometric view: Scroll (or trackpad pinch) zooms the 3D stack directly without re-rendering MRTs;
      // Shift+Scroll adjusts the underlying mathematical domain orthoScale.
      if (catastropheIsoRef.current && !event.shiftKey) {
        const zoomStep = event.ctrlKey ? 0.004 : 0.0012;
        const nextZoom = clampIsoZoom(isoZoomRef.current * Math.exp(-event.deltaY * zoomStep));
        isoZoomRef.current = nextZoom;
        setIsoZoom(nextZoom);
        isoCompositeDirtyRef.current = true;
        particleOverlayDirtyRef.current = true;
        return;
      }

      const nextScale = clamp(orthoScaleRef.current * Math.exp(event.deltaY * 0.0012), 1.0, 12.0);
      orthoScaleRef.current = nextScale;
      setOrthoScale(nextScale);
      dirtyRef.current = true;
      particleOverlayDirtyRef.current = true;
    };

    renderer.domElement.addEventListener('pointerdown', onCatastrophePointerDown, { capture: true });
    renderer.domElement.addEventListener('pointermove', onCatastrophePointerMove);
    renderer.domElement.addEventListener('pointerleave', onCatastrophePointerLeave);
    renderer.domElement.addEventListener('pointerup', onCatastrophePointerUp);
    renderer.domElement.addEventListener('pointercancel', onCatastrophePointerUp);
    renderer.domElement.addEventListener('contextmenu', onCatastropheContextMenu);
    renderer.domElement.addEventListener('dblclick', onCatastropheDoubleClick);
    renderer.domElement.addEventListener('wheel', onCatastropheWheel, { passive: false });

    const wormholeCenter = new THREE.Vector3();
    const forward = new THREE.Vector3();
    const right = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const camUp = new THREE.Vector3();
    const moveDir = new THREE.Vector3();
    const offset = new THREE.Vector3();
    const outward = new THREE.Vector3();
    let transitCooldown = 0;
    let frameId = 0;
    let lastHudTime = 0;
    let lastTime = performance.now();
    let disposed = false;

    const keysDown = new Set<string>();

    const isEditableTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      if (el.isContentEditable) return true;
      return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isRenderingMovieRef.current) {
        if (e.key === 'Escape') {
          renderAbortRef.current?.abort();
        }
        return;
      }

      if (e.key === 'Shift') {
        if (!e.repeat && !isEditableTarget(e.target)) {
          toggleUiRef.current();
        }
        return;
      }

      if (isEditableTarget(e.target)) {
        return;
      }

      if (appModeRef.current !== 'explorer') {
        return;
      }

      const k = e.key.toLowerCase();

      if ((k === 'h' || k === 'z') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (isPlayingAnimRef.current) {
          isPlayingAnimRef.current = false;
          setIsPlayingAnim(false);
        }
        centerDirectRef.current();
        return;
      }

      if (k === 'b' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        throwSingleParticleRef.current();
        return;
      }

      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'space', 'pageup', 'pagedown'].includes(k)) {
        e.preventDefault();
      }

      if (
        [
          'w', 'a', 's', 'd', 'q', 'e',
          'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
          ' ', 'space', 'r', 'pageup',
          'f', 'c', 'pagedown',
        ].includes(k)
      ) {
        if (isRenderingMovieRef.current) return;
        if (isPlayingAnimRef.current) {
          isPlayingAnimRef.current = false;
          setIsPlayingAnim(false);
        }
        keysDown.add(k === ' ' ? 'space' : k);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      keysDown.delete(k === ' ' ? 'space' : k);
    };

    const onWindowBlur = () => {
      keysDown.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    const syncParticleCanvasSize = () => {
      const pCanvas = particleCanvasRef.current;
      if (!pCanvas) return;
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(width * dpr));
      const targetH = Math.max(1, Math.round(height * dpr));
      if (pCanvas.width !== targetW || pCanvas.height !== targetH) {
        pCanvas.width = targetW;
        pCanvas.height = targetH;
      }
      particleOverlayDirtyRef.current = true;
    };

    let cachedForceGraph: MultiverseGraph | null = null;
    let cachedForceMouths: CompiledMouth[] = [];

    const drawTelemetryHexagon = (
      ctx: CanvasRenderingContext2D,
      width: number,
      height: number
    ) => {
      if (!mathHudOpenRef.current || isRenderingMovieRef.current) return;
      const pos = getTelemetryHexScreenPos();
      if (!pos) return;
      const [hx, hy] = pos;
      if (hx < -28 || hx > width + 28 || hy < -28 || hy > height + 28) return;

      const isCat = appModeRef.current === 'catastrophe';
      const isMet = isCat && metricStateRef.current.solverMode === 'metric';
      const isActive = Boolean(hexDragState) || hoveredHex;
      const o2d = activeThemeRef.current.catastrophe.overlay2d;
      const strokeColor = !isCat
        ? isActive
          ? o2d.hexExplorerActive
          : o2d.hexExplorer
        : isMet
          ? isActive
            ? o2d.hexMetricActive
            : o2d.hexMetric
          : isActive
            ? o2d.hexCatastropheActive
            : o2d.hexCatastrophe;
      const glowFill = !isCat
        ? o2d.hexExplorerGlow
        : isMet
          ? o2d.hexMetricGlow
          : o2d.hexCatastropheGlow;

      const r = isActive ? 12.5 : 11;
      const drawHexPath = (rad: number) => {
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const vx = hx + Math.cos(a) * rad;
          const vy = hy + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(vx, vy);
          else ctx.lineTo(vx, vy);
        }
        ctx.closePath();
      };

      ctx.save();
      // Subtle translucent interior wash
      drawHexPath(r);
      ctx.fillStyle = glowFill;
      ctx.fill();

      // Theme-contrasting halo for high legibility on any sky or grid
      drawHexPath(r);
      ctx.strokeStyle = o2d.hexHalo;
      ctx.lineWidth = isActive ? 4.2 : 3.6;
      ctx.lineJoin = 'miter';
      ctx.stroke();

      // Crisp colored regular hexagon
      drawHexPath(r);
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = isActive ? 2.0 : 1.65;
      ctx.stroke();

      // Optional subtle outer dashed halo while dragging
      if (hexDragState) {
        drawHexPath(r + 5);
        ctx.strokeStyle = strokeColor;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Tiny vertex alignment ticks on alternating corners
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      for (let i = 0; i < 6; i += 2) {
        const a = (i * Math.PI) / 3;
        ctx.moveTo(hx + Math.cos(a) * (r + 1.5), hy + Math.sin(a) * (r + 1.5));
        ctx.lineTo(hx + Math.cos(a) * (r + 4.5), hy + Math.sin(a) * (r + 4.5));
      }
      ctx.stroke();

      // Exact center sample point dot
      ctx.beginPath();
      ctx.arc(hx, hy, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = o2d.hexCenterFill;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy, 1.45, 0, Math.PI * 2);
      ctx.fillStyle = strokeColor;
      ctx.fill();

      ctx.restore();
    };

    // Offscreen cache for static Catastrophe Lab 2D canvas layers (calc bounds,
    // force field vector grid, painted target field) so particle stepping, hover,
    // slingshot aiming, and cursor hexagon moves only blit a single image.
    const staticOverlayCanvas = document.createElement('canvas');
    let staticCacheWidth = 0;
    let staticCacheHeight = 0;
    let staticCacheDpr = 0;
    let staticCacheScale = -1;
    let staticCacheCx = NaN;
    let staticCacheCy = NaN;
    let staticCacheDom: ControlAxisDomains | null = null;
    let staticCacheCalcBounds = false;
    let staticCacheForceVectors = false;
    let staticCacheGraph: MultiverseGraph | null = null;
    let staticCacheForceStyle = -1;
    let staticCacheTargetStyle = -1;
    let staticCacheTargetVersion = -1;
    let staticCacheThemeId = '';
    let staticCacheViewProjKey = '';

    const renderParticleOverlay = () => {
      const pCanvas = particleCanvasRef.current;
      if (!pCanvas) return;
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      const targetDpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(width * targetDpr));
      const targetH = Math.max(1, Math.round(height * targetDpr));
      if (pCanvas.width !== targetW || pCanvas.height !== targetH) {
        pCanvas.width = targetW;
        pCanvas.height = targetH;
      }
      const ctx = pCanvas.getContext('2d');
      if (!ctx) return;

      const dpr = pCanvas.width / Math.max(width, 1);

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (appModeRef.current !== 'catastrophe') {
        drawTelemetryHexagon(ctx, width, height);
        ctx.restore();
        return;
      }

      if (catastropheIsoRef.current) {
        if (metricStateRef.current.solverMode === 'sdf') {
          const activeThemeNow = activeThemeRef.current;
          const layerColors = ISO_LAYERS.map(
            (layer, idx) => activeThemeNow.catastrophe.isoRimHex[idx] ?? layer.color
          );
          const sel = isoRaySelectionRef.current;
          const inverseLens =
            isoRayModeRef.current === 'inverse' && sel && sel.kind === 'inverse'
              ? {
                  targetXY: sel.targetXY,
                  radius: isoInverseRadiusRef.current,
                  layerIndex: sel.layerIndex,
                }
              : null;
          renderCatastropheIsoOverlay({
            ctx,
            width,
            height,
            graph: catastropheGraphRef.current,
            controlCenter: controlCenterRef.current,
            orthoScale: Math.max(orthoScaleRef.current, 0.25),
            viewProj: evaluatedViewProjRef.current.mat,
            visibleLayers: isoLayerVisibleRef.current,
            layerOpacities: isoLayerOpacityRef.current,
            stackOptions: getIsoStackOptions(),
            layerColors,
            isDark: activeThemeNow.isDark,
            showSdfWireframe: isoShowSdfWireframeRef.current,
            rayMode: isoRayModeRef.current,
            rays: isoActiveRaysRef.current,
            inverseLens,
            pulseTimeSec: performance.now() * 0.001 - isoPulseStartSecRef.current,
            pulseDirection: isoInversePulseDirRef.current,
            plumbProbe: isoPlumbProbeRef.current,
            plumbPinned: isoRayPinnedRef.current,
          });
        }
        ctx.restore();
        return;
      }

      const scale = Math.max(orthoScaleRef.current, 0.25);
      const [cx, cy] = controlCenterRef.current;
      const activeViewProj = evaluatedViewProjRef.current.mat;
      const activeViewProjInv = evaluatedViewProjRef.current.inv;
      const projIsIdentity = isIdentityMat3(activeViewProj);
      const activeThemeNow = activeThemeRef.current;

      if (metricStateRef.current.solverMode === 'metric') {
        if (matrixEquationsRef.current.length > 0) {
          renderPlacedEquationsOverlay({
            ctx,
            width,
            height,
            controlCenter: [cx, cy],
            orthoScale: scale,
            viewProj: activeViewProj,
            viewProjInv: activeViewProjInv,
            equations: matrixEquationsRef.current,
            compiledMap: compiledEquationsRef.current,
            params: mathParamValuesRef.current,
            selectedEquationId: selectedEquationIdRef.current,
            isDark: activeThemeNow.isDark,
            interactiveDrag: Boolean(equationDragState || isPanningCatastrophe),
            cache: equationRenderCacheRef.current,
          });
        }
        if (pleccativeViewRef.current.enabled) {
          drawPleccativeOverlay({
            ctx,
            width,
            height,
            controlCenter: [cx, cy],
            orthoScale: scale,
            viewProj: activeViewProj,
            viewProjInv: activeViewProjInv,
            gridDensity: controlGridDensityRef.current,
            pleccativeView: pleccativeViewRef.current,
            expressions: graphExpressionsRef.current,
            compiledMap: compiledGraphExpressionsRef.current,
            isDark: activeThemeNow.isDark,
          });
        }
        if (graphExpressionsRef.current.length > 0) {
          const isGraphInteractive =
            Boolean(equationDragState || graphDragState || pointDragState || isPanningCatastrophe) ||
            mathParametersRef.current.some((p) => p.animated) ||
            performance.now() - lastParamSliderChangeAtRef.current < 160;
          renderGraphExpressionsOverlay({
            ctx,
            width,
            height,
            controlCenter: [cx, cy],
            orthoScale: scale,
            viewProj: activeViewProj,
            viewProjInv: activeViewProjInv,
            expressions: graphExpressionsRef.current,
            compiledMap: compiledGraphExpressionsRef.current,
            params: mathParamValuesRef.current,
            selectedGraphId: selectedGraphExpressionIdRef.current,
            hoveredGraphId,
            hoveredKeyPoint,
            isDark: activeThemeNow.isDark,
            implicitResolution: isGraphInteractive ? 72 : 120,
            interactive: isGraphInteractive,
            cache: equationRenderCacheRef.current,
          });
        }
        drawTelemetryHexagon(ctx, width, height);
        ctx.restore();
        return;
      }

      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const toPxX = (wx: number) => halfW + ((wx - cx) / scale) * halfH;
      const toPxY = (wy: number) => halfH - ((wy - cy) / scale) * halfH;
      const projPt = (wx: number, wy: number): [number, number] | null =>
        projIsIdentity
          ? [toPxX(wx), toPxY(wy)]
          : controlToScreenProjected(wx, wy, width, height, [cx, cy], scale, activeViewProj);
      const projDir = (
        wx: number,
        wy: number,
        dx: number,
        dy: number
      ): [number, number] | null => {
        const mag = Math.hypot(dx, dy);
        if (mag < 1e-8) return null;
        if (projIsIdentity) return [dx / mag, -dy / mag];
        const eps = Math.max(scale * 0.008, 0.015);
        const p0 = controlToScreenProjected(wx, wy, width, height, [cx, cy], scale, activeViewProj);
        const p1 = controlToScreenProjected(
          wx + (dx / mag) * eps,
          wy + (dy / mag) * eps,
          width,
          height,
          [cx, cy],
          scale,
          activeViewProj
        );
        if (!p0 || !p1) return null;
        const sdx = p1[0] - p0[0];
        const sdy = p1[1] - p0[1];
        const smag = Math.hypot(sdx, sdy);
        if (smag < 1e-6) return null;
        return [sdx / smag, sdy / smag];
      };
      const pxPerUnit = halfH / scale;
      const dom = axisDomainsRef.current;
      const ahStyles = arrowheadStylesRef.current;
      const showCalcBoundary = catastropheLayersRef.current.calcBoundary;
      const showForceVectors = catastropheLayersRef.current.forceVectors;
      const activeForceGraph = catastropheGraphRef.current;
      const targetGridVersion = targetGridVersionRef.current;

      const o2d = activeThemeNow.catastrophe.overlay2d;
      const themeRegimeParticles = o2d.regimeParticles;
      const getThemedRegimeParticle = (universeIdx: number) =>
        themeRegimeParticles[
          ((universeIdx % themeRegimeParticles.length) + themeRegimeParticles.length) %
            themeRegimeParticles.length
        ];

      const viewProjKey = projIsIdentity
        ? 'I'
        : activeViewProj.map((v) => v.toFixed(4)).join(',');

      const staticCacheDirty =
        staticCacheThemeId !== activeThemeNow.id ||
        staticCacheViewProjKey !== viewProjKey ||
        staticCacheWidth !== targetW ||
        staticCacheHeight !== targetH ||
        staticCacheDpr !== dpr ||
        staticCacheScale !== scale ||
        staticCacheCx !== cx ||
        staticCacheCy !== cy ||
        staticCacheDom !== dom ||
        staticCacheCalcBounds !== showCalcBoundary ||
        staticCacheForceVectors !== showForceVectors ||
        (showForceVectors &&
          (staticCacheGraph !== activeForceGraph ||
            staticCacheForceStyle !== ahStyles.forceField)) ||
        staticCacheTargetStyle !== ahStyles.paintedTarget ||
        staticCacheTargetVersion !== targetGridVersion;

      if (staticCacheDirty) {
        if (staticOverlayCanvas.width !== targetW || staticOverlayCanvas.height !== targetH) {
          staticOverlayCanvas.width = targetW;
          staticOverlayCanvas.height = targetH;
        }
        const sctx = staticOverlayCanvas.getContext('2d');
        if (sctx) {
          sctx.save();
          sctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          sctx.clearRect(0, 0, width, height);

          // 1. Fixed World-Space Anchored Chart Frame at Sim [-4.0, +4.0] × [-4.0, +4.0]
          const boxLeft = toPxX(WORLD_ANCHOR_MIN);
          const boxRight = toPxX(WORLD_ANCHOR_MAX);
          const boxTop = toPxY(WORLD_ANCHOR_MAX);
          const boxBottom = toPxY(WORLD_ANCHOR_MIN);
          const boxW = boxRight - boxLeft;
          const boxH = boxBottom - boxTop;

          if (showCalcBoundary && !projIsIdentity) {
            const pTL = projPt(WORLD_ANCHOR_MIN, WORLD_ANCHOR_MAX);
            const pTR = projPt(WORLD_ANCHOR_MAX, WORLD_ANCHOR_MAX);
            const pBR = projPt(WORLD_ANCHOR_MAX, WORLD_ANCHOR_MIN);
            const pBL = projPt(WORLD_ANCHOR_MIN, WORLD_ANCHOR_MIN);
            if (pTL && pTR && pBR && pBL) {
              sctx.save();
              sctx.strokeStyle = o2d.calcBorder;
              sctx.lineWidth = 1.25;
              sctx.setLineDash([6, 5]);
              sctx.beginPath();
              sctx.moveTo(pTL[0], pTL[1]);
              sctx.lineTo(pTR[0], pTR[1]);
              sctx.lineTo(pBR[0], pBR[1]);
              sctx.lineTo(pBL[0], pBL[1]);
              sctx.closePath();
              sctx.stroke();

              const oxL = projPt(WORLD_ANCHOR_MIN, 0);
              const oxR = projPt(WORLD_ANCHOR_MAX, 0);
              const oyB = projPt(0, WORLD_ANCHOR_MIN);
              const oyT = projPt(0, WORLD_ANCHOR_MAX);
              sctx.strokeStyle = o2d.calcOrigin;
              sctx.lineWidth = 1;
              sctx.setLineDash([3, 5]);
              sctx.beginPath();
              if (oxL && oxR) {
                sctx.moveTo(oxL[0], oxL[1]);
                sctx.lineTo(oxR[0], oxR[1]);
              }
              if (oyB && oyT) {
                sctx.moveTo(oyB[0], oyB[1]);
                sctx.lineTo(oyT[0], oyT[1]);
              }
              sctx.stroke();
              sctx.setLineDash([]);
              sctx.restore();
            }
          } else if (
            showCalcBoundary &&
            boxRight > -40 &&
            boxLeft < width + 40 &&
            boxBottom > -40 &&
            boxTop < height + 40
          ) {
            sctx.save();

            // Subtle exclusion wash outside the [-4, +4] calculation bounding box
            sctx.fillStyle = o2d.calcExclusionWash;
            sctx.beginPath();
            sctx.rect(0, 0, width, height);
            sctx.rect(boxLeft, boxTop, boxW, boxH);
            sctx.fill('evenodd');

            // Subtle origin crosshairs anchored to Sim (0, 0)
            const midX = toPxX(0);
            const midY = toPxY(0);
            sctx.strokeStyle = o2d.calcOrigin;
            sctx.lineWidth = 1;
            sctx.setLineDash([3, 5]);
            sctx.beginPath();
            sctx.moveTo(boxLeft, midY);
            sctx.lineTo(boxRight, midY);
            sctx.moveTo(midX, boxTop);
            sctx.lineTo(midX, boxBottom);
            sctx.stroke();

            // Dashed calculation exclusion perimeter around [-4, +4]
            sctx.strokeStyle = o2d.calcBorder;
            sctx.lineWidth = 1.25;
            sctx.setLineDash([6, 5]);
            sctx.strokeRect(boxLeft, boxTop, boxW, boxH);
            sctx.setLineDash([]);

            // Crisp corner registration brackets
            const cornerLen = 9;
            sctx.strokeStyle = o2d.calcBracket;
            sctx.lineWidth = 1.4;
            sctx.beginPath();
            sctx.moveTo(boxLeft, boxTop + cornerLen);
            sctx.lineTo(boxLeft, boxTop);
            sctx.lineTo(boxLeft + cornerLen, boxTop);
            sctx.moveTo(boxRight - cornerLen, boxTop);
            sctx.lineTo(boxRight, boxTop);
            sctx.lineTo(boxRight, boxTop + cornerLen);
            sctx.moveTo(boxLeft, boxBottom - cornerLen);
            sctx.lineTo(boxLeft, boxBottom);
            sctx.lineTo(boxLeft + cornerLen, boxBottom);
            sctx.moveTo(boxRight - cornerLen, boxBottom);
            sctx.lineTo(boxRight, boxBottom);
            sctx.lineTo(boxRight, boxBottom - cornerLen);
            sctx.stroke();

            // Major world-space ticks & real-world labels on bottom (X) and left (Y) frame edges
            const majorTicks = [-4, -2, 0, 2, 4];
            sctx.font = '500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
            sctx.lineWidth = 1;

            for (let tIdx = 0; tIdx < majorTicks.length; tIdx++) {
              const tick = majorTicks[tIdx];
              const isMid = tick === 0;
              const tickLen = isMid ? 6 : 4.5;

              // X-axis tick along bottom frame edge
              const tx = toPxX(tick);
              if (tx >= -40 && tx <= width + 40 && boxBottom >= -24 && boxBottom <= height + 24) {
                sctx.strokeStyle = isMid ? o2d.calcTickMid : o2d.calcTick;
                sctx.beginPath();
                sctx.moveTo(tx, boxBottom);
                sctx.lineTo(tx, boxBottom + tickLen);
                sctx.stroke();

                const xLabel = formatAxisValue(
                  simToReal(tick, DEFAULT_CALIBRATION_SPAN, dom.x),
                  dom.x
                );
                sctx.textAlign = 'center';
                sctx.textBaseline = 'top';
                sctx.fillStyle = o2d.calcLabelBg;
                const labelW = sctx.measureText(xLabel).width;
                sctx.fillRect(tx - labelW * 0.5 - 3, boxBottom + tickLen + 1, labelW + 6, 12);
                sctx.fillStyle = isMid ? o2d.calcLabelTextMid : o2d.calcLabelText;
                sctx.fillText(xLabel, tx, boxBottom + tickLen + 2);
              }

              // Y-axis tick along left frame edge
              const ty = toPxY(tick);
              if (ty >= -24 && ty <= height + 24 && boxLeft >= -60 && boxLeft <= width + 60) {
                sctx.strokeStyle = isMid ? o2d.calcTickMid : o2d.calcTick;
                sctx.beginPath();
                sctx.moveTo(boxLeft - tickLen, ty);
                sctx.lineTo(boxLeft, ty);
                sctx.stroke();

                const yLabel = formatAxisValue(
                  simToReal(tick, DEFAULT_CALIBRATION_SPAN, dom.y),
                  dom.y
                );
                sctx.textAlign = 'right';
                sctx.textBaseline = 'middle';
                sctx.fillStyle = o2d.calcLabelBg;
                const labelW = sctx.measureText(yLabel).width;
                sctx.fillRect(boxLeft - tickLen - labelW - 7, ty - 6, labelW + 6, 12);
                sctx.fillStyle = isMid ? o2d.calcLabelTextMid : o2d.calcLabelText;
                sctx.fillText(yLabel, boxLeft - tickLen - 4, ty);
              }
            }

            // Subtle anchor & calculation exclusion labels along the top frame edge
            if (boxTop >= 0 && boxTop <= height + 30) {
              sctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
              sctx.textBaseline = 'bottom';
              if (boxLeft >= -40 && boxLeft <= width + 40) {
                sctx.textAlign = 'left';
                sctx.fillStyle = o2d.calcTopLabelLeft;
                sctx.fillText(
                  `CALC BOUNDS [${WORLD_ANCHOR_MIN.toFixed(0)}, +${WORLD_ANCHOR_MAX.toFixed(0)}]`,
                  boxLeft + 2,
                  boxTop - 4
                );
              }
              if (boxRight >= 40 && boxRight <= width + 60 && boxW >= 210) {
                sctx.textAlign = 'right';
                sctx.fillStyle = o2d.calcTopLabelRight;
                sctx.fillText('OUTSIDE EXCLUDED FROM SOLVER', boxRight - 2, boxTop - 4);
              }
            }

            sctx.restore();
          }

          // 1.5. Local Force Field Vector Grid (actual summed forces at each control-plane position)
          if (showForceVectors) {
            if (activeForceGraph !== cachedForceGraph) {
              cachedForceGraph = activeForceGraph;
              cachedForceMouths = compileMouthsForUniverse(activeForceGraph, 0);
            }

            if (cachedForceMouths.length > 0) {
              const forceCell = Math.max(scale / 5.2, 0.22);
              const halfWorldW = (width / Math.max(height, 1)) * scale;
              let minWx = cx - halfWorldW - forceCell;
              let maxWx = cx + halfWorldW + forceCell;
              let minWy = cy - scale - forceCell;
              let maxWy = cy + scale + forceCell;
              if (!projIsIdentity) {
                minWx = Infinity;
                maxWx = -Infinity;
                minWy = Infinity;
                maxWy = -Infinity;
                for (let syi = 0; syi <= 2; syi++) {
                  for (let sxi = 0; sxi <= 2; sxi++) {
                    const wp = screenToControlProjected(
                      (sxi / 2) * width,
                      (syi / 2) * height,
                      width,
                      height,
                      [cx, cy],
                      scale,
                      activeViewProjInv
                    );
                    if (!wp) continue;
                    if (wp[0] < minWx) minWx = wp[0];
                    if (wp[0] > maxWx) maxWx = wp[0];
                    if (wp[1] < minWy) minWy = wp[1];
                    if (wp[1] > maxWy) maxWy = wp[1];
                  }
                }
                const maxSpan = Math.max(scale * 4.5, 14);
                minWx = Number.isFinite(minWx) ? Math.max(cx - maxSpan, minWx - forceCell) : cx - halfWorldW;
                maxWx = Number.isFinite(maxWx) ? Math.min(cx + maxSpan, maxWx + forceCell) : cx + halfWorldW;
                minWy = Number.isFinite(minWy) ? Math.max(cy - maxSpan, minWy - forceCell) : cy - scale;
                maxWy = Number.isFinite(maxWy) ? Math.min(cy + maxSpan, maxWy + forceCell) : cy + scale;
              }
              const ixStart = Math.floor(minWx / forceCell);
              const ixEnd = Math.ceil(maxWx / forceCell);
              const iyStart = Math.floor(minWy / forceCell);
              const iyEnd = Math.ceil(maxWy / forceCell);
              const forceCellPx = forceCell * pxPerUnit;
              const maxForcePx = Math.max(10, Math.min(34, forceCellPx * 0.62));
              const forceStyle = ahStyles.forceField;

              sctx.save();
              sctx.lineCap = 'round';
              sctx.lineJoin = 'round';

              for (let ix = ixStart; ix <= ixEnd; ix++) {
                const wx = (ix + 0.5) * forceCell;
                for (let iy = iyStart; iy <= iyEnd; iy++) {
                  const wy = (iy + 0.5) * forceCell;
                  const pt = projPt(wx, wy);
                  if (!pt) continue;
                  const [px, py] = pt;
                  if (px < -24 || px > width + 24 || py < -24 || py > height + 24) continue;

                  const sample = evalCompiledMouths2D(cachedForceMouths, wx, wy);
                  const mag = Math.hypot(sample.ax, sample.ay);
                  if (mag < 0.08) continue;

                  const dir = projDir(wx, wy, sample.ax, sample.ay);
                  if (!dir) continue;
                  const [ux, uy] = dir;
                  const norm = Math.min(1, mag / (mag + 3.2));
                  const lenPx = 7 + norm * (maxForcePx - 7);
                  const halfLen = lenPx * 0.5;
                  const x0 = px - ux * halfLen;
                  const y0 = py - uy * halfLen;
                  const x1 = px + ux * halfLen;
                  const y1 = py + uy * halfLen;

                  const headLen = Math.min(8.5, Math.max(5.0, lenPx * 0.36));
                  const headHalfW = headLen * 0.68;
                  const trim = Math.min(lenPx * 0.85, getArrowheadShaftTrim(forceStyle, headLen));
                  const sx1 = x1 - ux * trim;
                  const sy1 = y1 - uy * trim;

                  const alpha = 0.28 + norm * 0.64;
                  const [fr, fg, fb] = o2d.forceRgb;
                  const [fhr, fhg, fhb] = o2d.forceHeadRgb;
                  const strokeCol = `rgba(${fr}, ${fg}, ${fb}, ${alpha.toFixed(3)})`;
                  const headCol = `rgba(${fhr}, ${fhg}, ${fhb}, ${Math.min(0.96, alpha + 0.14).toFixed(3)})`;

                  sctx.strokeStyle = strokeCol;
                  sctx.lineWidth = 1.2 + norm * 0.55;
                  sctx.beginPath();
                  sctx.moveTo(x0, y0);
                  sctx.lineTo(sx1, sy1);
                  sctx.stroke();

                  drawCanvasArrowhead(
                    sctx,
                    x1,
                    y1,
                    ux,
                    uy,
                    headLen,
                    headHalfW,
                    forceStyle,
                    headCol,
                    1.2 + norm * 0.45
                  );
                }
              }
              sctx.restore();
            }
          }

          // 2. Painted Target Vector Field Overlay (full visible area; dimmer outside calculation bounds)
          const targetGrid = targetGridRef.current;
          const cellPx = targetGrid.cellSize * pxPerUnit;
          const maxArrowPx = Math.max(8, Math.min(34, cellPx * 0.92));
          const targetStyle = ahStyles.paintedTarget;

          sctx.save();
          sctx.lineCap = 'round';
          sctx.lineJoin = 'round';
          for (const cell of targetGrid.cells.values()) {
            if (cell.weight < 0.02) continue;

            const pt = projPt(cell.x, cell.y);
            if (!pt) continue;
            const [px, py] = pt;
            if (px < -28 || px > width + 28 || py < -28 || py > height + 28) continue;

            const tvx = cell.vx;
            const tvy = cell.vy;
            const mag = Math.hypot(tvx, tvy);
            if (mag < 1e-4) continue;

            const dir = projDir(cell.x, cell.y, tvx, tvy);
            if (!dir) continue;
            const [ux, uy] = dir;
            const lenPx = Math.min(maxArrowPx, 7 + mag * 4.4);
            const halfLen = lenPx * 0.5;
            const x0 = px - ux * halfLen;
            const y0 = py - uy * halfLen;
            const x1 = px + ux * halfLen;
            const y1 = py + uy * halfLen;

            const headLen = Math.min(7.5, Math.max(4.5, lenPx * 0.42));
            const headHalfW = headLen * 0.66;
            const trim = Math.min(lenPx * 0.85, getArrowheadShaftTrim(targetStyle, headLen));
            const sx1 = x1 - ux * trim;
            const sy1 = y1 - uy * trim;

            const inBounds = cell.inBounds;
            const alpha = inBounds
              ? 0.32 + Math.min(1, cell.weight) * 0.62
              : 0.16 + Math.min(1, cell.weight) * 0.28;
            const [pr, pg, pb] = inBounds ? o2d.paintedInRgb : o2d.paintedOutRgb;
            const [phr, phg, phb] = inBounds ? o2d.paintedInHeadRgb : o2d.paintedOutHeadRgb;
            sctx.strokeStyle = `rgba(${pr}, ${pg}, ${pb}, ${alpha.toFixed(3)})`;
            sctx.lineWidth = inBounds ? 1.45 : 1.15;
            sctx.setLineDash(inBounds ? [3, 2] : [2, 3]);
            sctx.beginPath();
            sctx.moveTo(x0, y0);
            sctx.lineTo(sx1, sy1);
            sctx.stroke();
            sctx.setLineDash([]);

            // STIXGeneral arrowhead
            const headColor = inBounds
              ? `rgba(${phr}, ${phg}, ${phb}, ${Math.min(1, alpha + 0.12).toFixed(3)})`
              : `rgba(${phr}, ${phg}, ${phb}, ${Math.min(0.6, alpha + 0.08).toFixed(3)})`;
            drawCanvasArrowhead(
              sctx,
              x1,
              y1,
              ux,
              uy,
              headLen,
              headHalfW,
              targetStyle,
              headColor,
              inBounds ? 1.35 : 1.1
            );

            // Anchor cell dot
            sctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${(alpha * (inBounds ? 0.75 : 0.65)).toFixed(3)})`;
            sctx.beginPath();
            sctx.arc(x0, y0, 1.35, 0, Math.PI * 2);
            sctx.fill();
          }
          sctx.restore();
          sctx.restore();

          staticCacheWidth = targetW;
          staticCacheHeight = targetH;
          staticCacheDpr = dpr;
          staticCacheScale = scale;
          staticCacheCx = cx;
          staticCacheCy = cy;
          staticCacheDom = dom;
          staticCacheCalcBounds = showCalcBoundary;
          staticCacheForceVectors = showForceVectors;
          staticCacheGraph = activeForceGraph;
          staticCacheForceStyle = ahStyles.forceField;
          staticCacheTargetStyle = ahStyles.paintedTarget;
          staticCacheTargetVersion = targetGridVersion;
          staticCacheThemeId = activeThemeNow.id;
          staticCacheViewProjKey = viewProjKey;
        }
      }

      if (staticOverlayCanvas.width > 0 && staticOverlayCanvas.height > 0) {
        ctx.drawImage(staticOverlayCanvas, 0, 0, width, height);
      }

      // 2.25. Isolated Color-Coded 3×3 Matrix Equation Overlays (SDF-style modulus bands, warped grids, folds, zeros, vectors, origin handles)
      if (matrixEquationsRef.current.length > 0) {
        renderPlacedEquationsOverlay({
          ctx,
          width,
          height,
          controlCenter: [cx, cy],
          orthoScale: scale,
          viewProj: activeViewProj,
          viewProjInv: activeViewProjInv,
          equations: matrixEquationsRef.current,
          compiledMap: compiledEquationsRef.current,
          params: mathParamValuesRef.current,
          selectedEquationId: selectedEquationIdRef.current,
          isDark: activeThemeNow.isDark,
          interactiveDrag: Boolean(equationDragState || isPanningCatastrophe),
          cache: equationRenderCacheRef.current,
        });
      }

      // 2.28. Optional Pleccative Cube-Root Dual Overlay (6-ray star, Eisenstein lattice, dual ticks)
      if (pleccativeViewRef.current.enabled) {
        drawPleccativeOverlay({
          ctx,
          width,
          height,
          controlCenter: [cx, cy],
          orthoScale: scale,
          viewProj: activeViewProj,
          viewProjInv: activeViewProjInv,
          gridDensity: controlGridDensityRef.current,
          pleccativeView: pleccativeViewRef.current,
          expressions: graphExpressionsRef.current,
          compiledMap: compiledGraphExpressionsRef.current,
          isDark: activeThemeNow.isDark,
        });
      }

      // 2.3. Explicit & Implicit Graph Expressions Overlay
      if (graphExpressionsRef.current.length > 0) {
        const isGraphInteractive =
          Boolean(equationDragState || graphDragState || pointDragState || isPanningCatastrophe) ||
          mathParametersRef.current.some((p) => p.animated) ||
          performance.now() - lastParamSliderChangeAtRef.current < 160;
        renderGraphExpressionsOverlay({
          ctx,
          width,
          height,
          controlCenter: [cx, cy],
          orthoScale: scale,
          viewProj: activeViewProj,
          viewProjInv: activeViewProjInv,
          expressions: graphExpressionsRef.current,
          compiledMap: compiledGraphExpressionsRef.current,
          params: mathParamValuesRef.current,
          selectedGraphId: selectedGraphExpressionIdRef.current,
          hoveredGraphId,
          hoveredKeyPoint,
          isDark: activeThemeNow.isDark,
          implicitResolution: isGraphInteractive ? 72 : 120,
          interactive: isGraphInteractive,
          cache: equationRenderCacheRef.current,
        });
      }

      // 2.5. Interactive Fold Generator Handles & Name Tags
      const generators = catastropheGraphRef.current.wormholes;
      if (generators.length > 0) {
        ctx.save();
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        for (let i = 0; i < generators.length; i++) {
          const gen = generators[i];
          const genPt = projPt(gen.mouthA.position[0], gen.mouthA.position[1]);
          if (!genPt) continue;
          const [gx, gy] = genPt;
          if (gx < -80 || gx > width + 80 || gy < -60 || gy > height + 60) continue;

          const ft = gen.fieldType ?? 0;
          const genRgb = ft === 1 ? o2d.genCuspRgb : ft === 2 ? o2d.genRepellerRgb : o2d.genAttractorRgb;
          const rgb = `${genRgb[0]}, ${genRgb[1]}, ${genRgb[2]}`;
          const isSelected = gen.id === selectedGeneratorIdRef.current;
          const isHovered = gen.id === hoveredGeneratorId;
          const isDragging = generatorDragState?.generatorId === gen.id;
          const active = isSelected || isHovered || isDragging;

          // Subtle footprint halo on selected/hovered/dragged generator
          if (active) {
            const haloR = Math.max(
              15,
              gen.radius * Math.max(gen.scale[0], gen.scale[1]) * 0.72 * pxPerUnit
            );
            ctx.strokeStyle = `rgba(${rgb}, ${isDragging ? 0.7 : isSelected ? 0.45 : 0.35})`;
            ctx.lineWidth = isDragging ? 1.4 : 1.05;
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.arc(gx, gy, haloR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Center CAD grab handle
          const nodeR = isDragging ? 8 : isSelected ? 7 : isHovered ? 6.5 : 5;
          ctx.fillStyle = o2d.genNodeFill;
          ctx.beginPath();
          ctx.arc(gx, gy, nodeR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = `rgba(${rgb}, ${active ? 0.96 : 0.72})`;
          ctx.lineWidth = active ? 1.75 : 1.25;
          ctx.beginPath();
          ctx.arc(gx, gy, nodeR, 0, Math.PI * 2);
          ctx.stroke();

          if (active) {
            const tickOut = nodeR + 3.5;
            ctx.strokeStyle = `rgba(${rgb}, 0.72)`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(gx - tickOut, gy);
            ctx.lineTo(gx - nodeR - 1, gy);
            ctx.moveTo(gx + nodeR + 1, gy);
            ctx.lineTo(gx + tickOut, gy);
            ctx.moveTo(gx, gy - tickOut);
            ctx.lineTo(gx, gy - nodeR - 1);
            ctx.moveTo(gx, gy + nodeR + 1);
            ctx.lineTo(gx, gy + tickOut);
            ctx.stroke();
          }

          ctx.fillStyle = `rgba(${rgb}, ${active ? 1.0 : 0.88})`;
          ctx.beginPath();
          ctx.arc(gx, gy, active ? 2.4 : 1.9, 0, Math.PI * 2);
          ctx.fill();

          // Name tag tucked cleanly below handle
          const displayName = (gen.name || '').trim() || gen.id;
          const labelW = ctx.measureText(displayName).width;
          const pillW = labelW + 10;
          const pillH = 14;
          const pillY = gy + nodeR + 10;
          ctx.fillStyle = active ? o2d.genTagBgActive : o2d.genTagBg;
          ctx.fillRect(gx - pillW * 0.5, pillY - pillH * 0.5, pillW, pillH);
          ctx.strokeStyle = `rgba(${rgb}, ${active ? 0.78 : 0.34})`;
          ctx.lineWidth = active ? 1 : 0.8;
          ctx.strokeRect(gx - pillW * 0.5, pillY - pillH * 0.5, pillW, pillH);
          ctx.fillStyle = active ? o2d.genTagTextActive : o2d.genTagText;
          ctx.fillText(displayName, gx, pillY + 0.5);
        }

        ctx.restore();
      }

      // 3. Particle Probe Trails & Heads
      const list = particlesRef.current;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Draw fading polyline trails colored per-segment by phase regime
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const trail = p.trail;
        const n = trail.length;
        if (n >= 2) {
          for (let j = 1; j < n; j++) {
            const prev = trail[j - 1];
            const curr = trail[j];
            const t = j / (n - 1);
            const alpha = 0.07 + t * t * 0.82;
            const [r, g, b] = getThemedRegimeParticle(curr.universeIdx).trailRgb;
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1.1 + t * 1.45;
            const prevPt = projPt(prev.x, prev.y);
            const currPt = projPt(curr.x, curr.y);
            if (prevPt && currPt) {
              ctx.beginPath();
              ctx.moveTo(prevPt[0], prevPt[1]);
              ctx.lineTo(currPt[0], currPt[1]);
              ctx.stroke();
            }
          }
        }

        // Draw crisp glowing particle head
        const headPt = projPt(p.x, p.y);
        if (!headPt) continue;
        const [hx, hy] = headPt;
        if (hx < -32 || hx > width + 32 || hy < -32 || hy > height + 32) continue;

        const colors = getThemedRegimeParticle(p.universeIdx);
        const [r, g, b] = colors.trailRgb;

        // Expanding phase-transition snap ring right after crossing an SDF throat
        const sinceCross = p.age - p.lastCrossAge;
        if (p.crossings > 0 && sinceCross >= 0 && sinceCross < 0.48) {
          const prog = sinceCross / 0.48;
          ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${((1 - prog) * 0.85).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(hx, hy, 4.5 + prog * 12.5, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Outer soft glow
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.32)`;
        ctx.beginPath();
        ctx.arc(hx, hy, 6.2, 0, Math.PI * 2);
        ctx.fill();

        // Bright core dot
        ctx.fillStyle = colors.core;
        ctx.beginPath();
        ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw active slingshot launch vector when user is dragging in Fire mode
      if (slingshotState) {
        const sPt = projPt(slingshotState.startWorldX, slingshotState.startWorldY);
        const ePt = projPt(slingshotState.curWorldX, slingshotState.curWorldY);
        if (sPt && ePt) {
        const [sx, sy] = sPt;
        const [ex, ey] = ePt;
        const dxPx = ex - sx;
        const dyPx = ey - sy;
        const distPx = Math.hypot(dxPx, dyPx);
        const [sr, sg, sb] = o2d.slingshotRgb;

        // Anchor crosshair circle
        ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, 0.92)`;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = o2d.slingshotCore;
        ctx.beginPath();
        ctx.arc(sx, sy, 2.2, 0, Math.PI * 2);
        ctx.fill();

        if (distPx >= 6) {
          const ux = dxPx / distPx;
          const uy = dyPx / distPx;
          const launchStyle = ahStyles.slingshot;
          const headLen = 10.5;
          const headW = 6.8;
          const trim = Math.min(distPx * 0.85, getArrowheadShaftTrim(launchStyle, headLen));

          ctx.strokeStyle = `rgba(${sr}, ${sg}, ${sb}, 0.95)`;
          ctx.lineWidth = 1.8;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex - ux * trim, ey - uy * trim);
          ctx.stroke();
          ctx.setLineDash([]);

          // STIXGeneral arrowhead
          drawCanvasArrowhead(
            ctx,
            ex,
            ey,
            ux,
            uy,
            headLen,
            headW,
            launchStyle,
            `rgba(${sr}, ${sg}, ${sb}, 0.98)`,
            1.8
          );

          // Real-world calibrated launch vector readout
          const launchVx = clamp(
            (slingshotState.curWorldX - slingshotState.startWorldX) * 2.4,
            -14,
            14
          );
          const launchVy = clamp(
            (slingshotState.curWorldY - slingshotState.startWorldY) * 2.4,
            -14,
            14
          );
          const dom = axisDomainsRef.current;
          const dvxReal = simDeltaToReal(launchVx, DEFAULT_CALIBRATION_SPAN, dom.x);
          const dvyReal = simDeltaToReal(launchVy, DEFAULT_CALIBRATION_SPAN, dom.y);
          ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.fillStyle = o2d.slingshotText;
          ctx.fillText(
            `Δ ${formatAxisDelta(dvxReal, dom.x)}, ${formatAxisDelta(dvyReal, dom.y)}`,
            ex + 8,
            ey - 6
          );
        }
        }
      }

      // 4. Live Brush Cursor Overlay with Falloff Gradient Preview when Brush Field tool is active
      if (catastropheInteractionModeRef.current === 'brush' && brushHoverWorld) {
        const bPt = projPt(brushHoverWorld[0], brushHoverWorld[1]);
        if (bPt) {
        const [bx, by] = bPt;
        const rPx = Math.max(10, brushRadiusRef.current * pxPerUnit);
        const falloff = brushFalloffRef.current;
        const strength = brushStrengthRef.current;
        const activeStroke = Boolean(brushStrokeState);
        const [br, bg, bb] = o2d.brushRgb;
        const [bir, big, bib] = o2d.brushInnerRgb;

        ctx.save();

        // Radial gradient previewing the active Blender-style falloff profile & strength
        const grad = ctx.createRadialGradient(bx, by, 0, bx, by, rPx);
        const peakAlpha = (activeStroke ? 0.34 : 0.24) * (0.35 + 0.65 * strength);
        const stops = [0, 0.2, 0.4, 0.6, 0.8, 0.95, 1.0];
        for (const s of stops) {
          const w = s === 1.0 && falloff !== 'constant' ? 0 : evaluateBrushFalloff(s, falloff);
          const a = Math.max(0, Math.min(0.45, w * peakAlpha));
          grad.addColorStop(s, `rgba(${br}, ${bg}, ${bb}, ${a.toFixed(3)})`);
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(bx, by, rPx, 0, Math.PI * 2);
        ctx.fill();

        // Subtle inner half-power contour ring (f(d) = 0.5) showing falloff concentration
        const halfRatio = getFalloffHalfPowerRadius(falloff);
        const innerR = rPx * halfRatio;
        if (innerR >= 5 && falloff !== 'constant') {
          ctx.strokeStyle = activeStroke
            ? `rgba(${bir}, ${big}, ${bib}, 0.55)`
            : `rgba(${bir}, ${big}, ${bib}, 0.34)`;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.arc(bx, by, innerR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        // Crisp outer brush footprint reticle
        ctx.strokeStyle = activeStroke
          ? `rgba(${br}, ${bg}, ${bb}, 0.96)`
          : `rgba(${br}, ${bg}, ${bb}, 0.78)`;
        ctx.lineWidth = activeStroke ? 1.6 : 1.25;
        ctx.beginPath();
        ctx.arc(bx, by, rPx, 0, Math.PI * 2);
        ctx.stroke();

        // Center focal dot
        ctx.fillStyle = o2d.brushCore;
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fill();

        // Compact live readout tag next to reticle (radius, strength, falloff profile)
        const falloffShort =
          BRUSH_FALLOFF_PROFILES.find((p) => p.id === falloff)?.shortLabel ?? falloff;
        const badgeText = `R ${brushRadiusRef.current.toFixed(2)} · ${Math.round(
          strength * 100
        )}% · ${falloffShort}`;
        ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
        const textW = ctx.measureText(badgeText).width;
        const tagX = clamp(bx + rPx * 0.72 + 8, 8, Math.max(8, width - textW - 18));
        const tagY = clamp(by - rPx * 0.72 - 4, 18, Math.max(18, height - 10));
        ctx.fillStyle = o2d.brushTagBg;
        ctx.fillRect(tagX - 4, tagY - 10, textW + 8, 14);
        ctx.strokeStyle = `rgba(${br}, ${bg}, ${bb}, 0.45)`;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(tagX - 4, tagY - 10, textW + 8, 14);
        ctx.fillStyle = o2d.brushTagText;
        ctx.fillText(badgeText, tagX, tagY);

        ctx.restore();
        }
      }

      if (catastropheInteractionModeRef.current === 'probe' && probeWorld && probeSample) {
        const pPt = projPt(probeWorld[0], probeWorld[1]);
        if (pPt) {
        const [px, py] = pPt;
        ctx.save();
        ctx.strokeStyle = o2d.probeStroke;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.moveTo(px - 11, py);
        ctx.lineTo(px + 11, py);
        ctx.moveTo(px, py - 11);
        ctx.lineTo(px, py + 11);
        ctx.stroke();

        const probeStyle = ahStyles.probeResult;
        for (let i = probeSample.sheets.length - 1; i >= 0; i--) {
          const sheet = probeSample.sheets[i];
          const mag = Math.hypot(sheet.ax, sheet.ay);
          if (mag < 0.04) continue;
          const len = Math.min(70, 16 + mag * 5);
          const ux = sheet.ax / mag;
          const uy = -sheet.ay / mag;
          const ex = px + ux * len;
          const ey = py + uy * len;
          const head = i === 0 ? 10 : 8.5;
          const wing = i === 0 ? 6.5 : 5.4;
          const trim = Math.min(len * 0.8, getArrowheadShaftTrim(probeStyle, head));
          const [r, g, b] = getThemedRegimeParticle(sheet.universeIdx).trailRgb;
          const colStr = `rgba(${r}, ${g}, ${b}, 0.95)`;
          const lw = i === 0 ? 2.1 : 1.4;
          ctx.strokeStyle = colStr;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(ex - ux * trim, ey - uy * trim);
          ctx.stroke();
          drawCanvasArrowhead(ctx, ex, ey, ux, uy, head, wing, probeStyle, colStr, lw);
        }
        ctx.restore();
        }
      }

      drawTelemetryHexagon(ctx, width, height);
      ctx.restore();
    };

    const applySize = () => {
      if (contextLost || renderer.getContext().isContextLost()) return;
      const width = container.clientWidth || 1;
      const height = container.clientHeight || 1;
      const pixelRatio = computeEffectivePixelRatio(
        qualityRef.current,
        window.devicePixelRatio || 1
      );
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      viewCamera.aspect = width / Math.max(height, 1);
      viewCamera.updateProjectionMatrix();
      renderer.getDrawingBufferSize(uniforms.uResolution.value);
      const buf = uniforms.uResolution.value;
      if (isoTarget.width !== buf.x || isoTarget.height !== buf.y) {
        isoTarget.setSize(Math.max(1, Math.round(buf.x)), Math.max(1, Math.round(buf.y)));
        isoTargetPopulated = false;
      }
      syncParticleCanvasSize();
      setCatastropheViewportSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height }
      );
      dirtyRef.current = true;
    };
    applySize();
    applySizeRef.current = applySize;

    const getActiveClusterTarget = (universeIdxOverride?: number) => {
      const g = buildRenderGraph();
      const packed = packMultiverseToFloatBuffers(g);
      const rawU = universeIdxOverride !== undefined ? universeIdxOverride : roomRef.current;
      const safeU = clamp(rawU, 0, Math.max(0, packed.universeCount - 1));
      const slice = packed.universeMouthSlices[safeU];
      if (!slice || slice.count === 0) {
        return {
          center: [0, 0, 3] as [number, number, number],
          extent: 1,
          mouthCount: 0,
        };
      }
      return {
        center: slice.clusterCenter,
        extent: Math.max(slice.clusterRadius, 0.25),
        mouthCount: slice.count,
      };
    };

    const centerWormholeDirectly = () => {
      const { center, extent, mouthCount } = getActiveClusterTarget();
      const [wx, wy, wz] = center;
      const distance = mouthCount > 1 ? Math.max(5.2, extent * 1.95) : Math.max(2.8, extent * 3.15);
      const side = viewCamera.position.z > wz ? 1 : -1;
      const cameraZ = wz + side * distance;

      viewCamera.position.set(wx, wy, cameraZ);
      controls.target.set(wx, wy, wz);
      viewCamera.up.set(0, 1, 0);
      viewCamera.lookAt(wx, wy, wz);
      controls.update();
      dirtyRef.current = true;
    };
    centerDirectRef.current = centerWormholeDirectly;

    const frameWormhole = (universeIdxOverride?: number) => {
      const { center, extent, mouthCount } = getActiveClusterTarget(universeIdxOverride);
      const [x, y, z] = center;
      const distance = mouthCount > 1 ? Math.max(5.6, extent * 2.15) : Math.max(2.6, extent * 3.4);
      viewCamera.up.set(0, 1, 0);
      viewCamera.position.set(x, y + (mouthCount > 1 ? 0.35 : extent * 0.22), z - distance);
      controls.target.set(x, y, z);
      viewCamera.lookAt(x, y, z);
      controls.update();
      dirtyRef.current = true;
    };
    frameRef.current = () => frameWormhole();

    const frameSpecificMouth = (
      universeIndex: number,
      pos: [number, number, number],
      rad: number
    ) => {
      const clampedU = clamp(universeIndex, 0, Math.max(0, graphRef.current.universes.length - 1));
      roomRef.current = clampedU;
      setRoom(clampedU);
      const distance = Math.max(2.6, Math.max(rad, 0.4) * 3.4);
      viewCamera.up.set(0, 1, 0);
      viewCamera.position.set(pos[0], pos[1] + rad * 0.25, pos[2] - distance);
      controls.target.set(pos[0], pos[1], pos[2]);
      viewCamera.lookAt(pos[0], pos[1], pos[2]);
      controls.update();
      overlayDirtyRef.current = true;
      dirtyRef.current = true;
    };
    frameMouthRef.current = frameSpecificMouth;

    const crossThroat = (forceAim: boolean) => {
      const g = buildRenderGraph();
      const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const nearest = findNearestMouthInUniverse(g, safeU, [
        viewCamera.position.x,
        viewCamera.position.y,
        viewCamera.position.z,
      ]);
      if (!nearest) return;

      viewCamera.getWorldDirection(forward);
      const crossed = crossMouthWorld(
        nearest,
        [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
        [forward.x, forward.y, forward.z],
        forceAim
      );

      const exit = wormholeCenter.set(
        crossed.exitPosition[0],
        crossed.exitPosition[1],
        crossed.exitPosition[2]
      );
      outward.set(crossed.exitForward[0], crossed.exitForward[1], crossed.exitForward[2]);
      const lookDist = Math.max(nearest.wormhole.radius * 3.2, 2.6);
      const ahead = offset.copy(exit).addScaledVector(outward, lookDist);

      viewCamera.up.set(0, 1, 0);
      viewCamera.position.copy(exit);
      viewCamera.lookAt(ahead);
      controls.target.copy(ahead);
      controls.update();

      roomRef.current = crossed.destUniverseIndex;
      setRoom(crossed.destUniverseIndex);
      overlayDirtyRef.current = true;
      dirtyRef.current = true;
    };

    const enterThroat = () => {
      crossThroat(true);
      transitCooldown = 10;
    };
    enterThroatRef.current = enterThroat;

    const transitIfInside = () => {
      if (transitCooldown > 0) {
        transitCooldown -= 1;
        return;
      }
      const g = buildRenderGraph();
      const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const nearest = findNearestMouthInUniverse(g, safeU, [
        viewCamera.position.x,
        viewCamera.position.y,
        viewCamera.position.z,
      ]);
      if (!nearest || nearest.gap >= nearest.effectiveR * 0.02) return;
      crossThroat(false);
      transitCooldown = 6;
    };

    const handleKeyboardInput = (deltaSeconds: number) => {
      const stick = virtualStickRef.current;
      const hasStick =
        Math.abs(stick.moveX) > 0.02 ||
        Math.abs(stick.moveZ) > 0.02 ||
        Math.abs(stick.moveY) > 0.02 ||
        Math.abs(stick.lookYaw) > 0.02;

      if (keysDown.size === 0 && !hasStick) return false;

      viewCamera.updateMatrixWorld();
      const basis = viewCamera.matrixWorld.elements;
      right.set(basis[0], basis[1], basis[2]);
      camUp.set(basis[4], basis[5], basis[6]);
      forward.set(-basis[8], -basis[9], -basis[10]);

      const moveSpeed = 3.5 * deltaSeconds;
      const rotateSpeed = 1.6 * deltaSeconds;

      moveDir.set(0, 0, 0);

      if (keysDown.has('w') || keysDown.has('arrowup')) moveDir.add(forward);
      if (keysDown.has('s') || keysDown.has('arrowdown')) moveDir.sub(forward);
      if (keysDown.has('d') || keysDown.has('arrowright')) moveDir.add(right);
      if (keysDown.has('a') || keysDown.has('arrowleft')) moveDir.sub(right);
      if (keysDown.has('space') || keysDown.has('r') || keysDown.has('pageup')) {
        moveDir.add(up);
      }
      if (keysDown.has('c') || keysDown.has('f') || keysDown.has('pagedown')) {
        moveDir.sub(up);
      }

      if (moveDir.lengthSq() > 1e-6) {
        moveDir.normalize();
      }

      const STICK_SPEED_SCALE = 0.7;

      if (hasStick) {
        const sx = Math.abs(stick.moveX) > 0.02 ? stick.moveX : 0;
        const sz = Math.abs(stick.moveZ) > 0.02 ? stick.moveZ : 0;
        const sy = Math.abs(stick.moveY) > 0.02 ? stick.moveY : 0;
        const sLen = Math.hypot(sx, sz, sy);
        const sFactor = sLen > 1 ? STICK_SPEED_SCALE / sLen : STICK_SPEED_SCALE;
        if (sx !== 0) moveDir.addScaledVector(right, sx * sFactor);
        if (sz !== 0) moveDir.addScaledVector(forward, sz * sFactor);
        if (sy !== 0) moveDir.addScaledVector(up, sy * sFactor);
        if (moveDir.lengthSq() > 1) {
          moveDir.normalize();
        }
      }

      let changed = false;

      if (moveDir.lengthSq() > 1e-6) {
        moveDir.multiplyScalar(moveSpeed);
        viewCamera.position.add(moveDir);
        controls.target.add(moveDir);
        changed = true;
      }

      let yaw = 0;
      if (keysDown.has('q')) yaw += rotateSpeed;
      if (keysDown.has('e')) yaw -= rotateSpeed;
      if (Math.abs(stick.lookYaw) > 0.02) {
        yaw -= stick.lookYaw * rotateSpeed * STICK_SPEED_SCALE;
      }

      if (Math.abs(yaw) > 1e-6) {
        const ahead = Math.max(controls.target.distanceTo(viewCamera.position), 2.5);
        viewCamera.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(camUp, yaw));
        viewCamera.updateMatrixWorld();
        const turned = viewCamera.matrixWorld.elements;
        forward.set(-turned[8], -turned[9], -turned[10]);
        controls.target.copy(viewCamera.position).addScaledVector(forward, ahead);
        changed = true;
      }

      if (changed) {
        controls.update();
        dirtyRef.current = true;
      }

      return changed;
    };

    const syncShaderUniforms = () => {
      if (activeThemeRef.current.id !== lastSyncedThemeId) {
        lastSyncedThemeId = activeThemeRef.current.id;
        syncThemeToUniforms(
          activeThemeRef.current,
          uniforms.uThemePal.value,
          uniforms.uThemeIsDark,
          isoUniforms
        );
      }
      const isCatastrophe = appModeRef.current === 'catastrophe';
      uniforms.uCameraPos.value.copy(viewCamera.position);
      uniforms.uCameraQuat.value.set(
        viewCamera.quaternion.x,
        viewCamera.quaternion.y,
        viewCamera.quaternion.z,
        viewCamera.quaternion.w
      );
      uniforms.uMaxSteps.value = clamp(Math.round(stepsRef.current), 20, 150);
      uniforms.uMaxCrossings.value = clamp(Math.round(maxCrossingsRef.current), 1, 16);
      uniforms.uDiagnosticMode.value = diagnosticModeRef.current;
      uniforms.uShowSelfMarker.value = showSelfMarkerRef.current ? 1.0 : 0.0;
      uniforms.uAppMode.value = isCatastrophe ? 1 : 0;
      uniforms.uOrthoScale.value = orthoScaleRef.current;
      uniforms.uControlCenter.value.set(
        controlCenterRef.current[0],
        controlCenterRef.current[1]
      );
      const vpInv = evaluatedViewProjRef.current.inv;
      uniforms.uViewProjInv.value.set(
        vpInv[0],
        vpInv[1],
        vpInv[2],
        vpInv[3],
        vpInv[4],
        vpInv[5],
        vpInv[6],
        vpInv[7],
        vpInv[8]
      );
      uniforms.uControlGridDensity.value = controlGridDensityRef.current;
      const layersState = catastropheLayersRef.current;
      uniforms.uCatastropheLayers.value.set(
        layersState.cartesianGrid ? 1 : 0,
        layersState.displacementVectors ? 1 : 0,
        layersState.bifurcationFolds ? 1 : 0,
        layersState.phaseRegimes ? 1 : 0
      );
      const activeArrowheads = arrowheadStylesRef.current;
      uniforms.uArrowHeadStyles.value.set(
        activeArrowheads.baseFlat,
        activeArrowheads.baseFolded,
        activeArrowheads.baseOtherWorld,
        0
      );
      const activeMetric = metricStateRef.current;
      uniforms.uSolverMode.value = activeMetric.solverMode === 'metric' ? 1 : 0;
      uniforms.uMetricPreset.value = 0; // Phase 1: Euclidean plane (0)
      uniforms.uMetricPin.value.set(activeMetric.priorPin[0], activeMetric.priorPin[1]);
      uniforms.uMetricParams.value.set(
        activeMetric.showDistanceRings ? 1 : 0,
        activeMetric.showCurvature ? 1 : 0,
        0,
        0
      );

      const activeSourceGraph = isCatastrophe ? catastropheGraphRef.current : graphRef.current;
      const activeSkyVersion = isCatastrophe ? 0 : skyVersion;
      const activePreviewVersion = isCatastrophe ? 0 : gridLinePreviewVersionRef.current;

      if (
        activeSourceGraph !== lastPackedGraph ||
        appModeRef.current !== lastPackedMode ||
        activeSkyVersion !== lastPackedSkyVersion ||
        activePreviewVersion !== lastPackedPreviewVersion
      ) {
        const nextPacked = packMultiverseToFloatBuffers(buildRenderGraph(), {
          universeData: packedGraph.universeData,
          mouthData: packedGraph.mouthData,
          gridOverrideData: packedGraph.gridOverrideData,
        });

        if (nextPacked.universeData !== packedGraph.universeData) {
          universeDataTex.dispose();
          universeDataTex = createFloatTableTexture(
            nextPacked.universeData,
            nextPacked.universeWidth,
            nextPacked.universeHeight
          );
          uniforms.uUniverseData.value = universeDataTex;
        } else {
          universeDataTex.needsUpdate = true;
        }

        if (nextPacked.mouthData !== packedGraph.mouthData) {
          mouthDataTex.dispose();
          mouthDataTex = createFloatTableTexture(
            nextPacked.mouthData,
            nextPacked.mouthWidth,
            nextPacked.mouthHeight
          );
          uniforms.uMouthData.value = mouthDataTex;
        } else {
          mouthDataTex.needsUpdate = true;
        }

        if (nextPacked.gridOverrideData !== packedGraph.gridOverrideData) {
          gridOverrideTex.dispose();
          gridOverrideTex = createByteTableTexture(
            nextPacked.gridOverrideData,
            nextPacked.gridOverrideWidth,
            nextPacked.gridOverrideHeight
          );
          uniforms.uGridLineOverrides.value = gridOverrideTex;
        } else {
          gridOverrideTex.needsUpdate = true;
        }

        packedGraph = nextPacked;
        activeShapeIds = extractActiveShapeIds(activeSourceGraph);
        void ensurePolyhedraForShapes(activeShapeIds);
        refreshPolyTexture(activeShapeIds);
        lastPackedGraph = activeSourceGraph;
        lastPackedMode = appModeRef.current;
        lastPackedSkyVersion = activeSkyVersion;
        lastPackedPreviewVersion = activePreviewVersion;
      }

      const clampedStart = isCatastrophe
        ? 0
        : clamp(roomRef.current, 0, Math.max(0, packedGraph.universeCount - 1));
      uniforms.uStartUniverse.value = clampedStart;
      uniforms.uUniverseCount.value = packedGraph.universeCount;
      uniforms.uMouthCount.value = packedGraph.mouthCount;
      uniforms.uSkyArray.value = skyArrayManager.getTexture();
      if (polyhedronLoadGeneration() !== lastPolyGeneration) {
        refreshPolyTexture(activeShapeIds);
      }
      const hasHeavyBvhPoly =
        activeShapeIds.some((id) => isPolyhedronShape(id)) &&
        !allActivePolyhedraUseConvexFastPath(activeShapeIds);
      if (hasHeavyBvhPoly) {
        uniforms.uMaxSteps.value = Math.min(uniforms.uMaxSteps.value, 84);
      }
      uniforms.uRadialPassThrough.value = getRadialGluePassThrough() ? 1 : 0;

      // Pack active 3D rolling particles for Wormhole Explorer raymarching
      const activeBalls = isCatastrophe ? [] : explorerParticlesRef.current;
      if (activeBalls.length > 0 || lastPackedParticleCount !== 0) {
        packedParticles = packWormholeParticlesToFloatBuffers(activeBalls, {
          data: packedParticles.data,
          universeRanges: packedParticles.universeRanges,
          universeBounds: packedParticles.universeBounds,
        });
        uniforms.uParticleCount.value = packedParticles.count;
        for (let u = 0; u < MAX_PARTICLE_UNIVERSE_BUCKETS; u++) {
          particleUniRangeVecs[u].set(
            packedParticles.universeRanges[u * 2],
            packedParticles.universeRanges[u * 2 + 1]
          );
          particleUniBoundVecs[u].set(
            packedParticles.universeBounds[u * 4 + 0],
            packedParticles.universeBounds[u * 4 + 1],
            packedParticles.universeBounds[u * 4 + 2],
            packedParticles.universeBounds[u * 4 + 3]
          );
        }
        if (packedParticles.count > 0) {
          particleDataTex.needsUpdate = true;
        }
        lastPackedParticleCount = packedParticles.count;
      }
    };

    throwSingleParticleRef.current = () => {
      const g = graphRef.current;
      const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const ball = spawnExplorerParticle(
        g,
        safeU,
        [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
        [
          viewCamera.quaternion.x,
          viewCamera.quaternion.y,
          viewCamera.quaternion.z,
          viewCamera.quaternion.w,
        ],
        {
          speed: explorerThrowSpeedRef.current,
          radius: explorerBallRadiusRef.current,
          aimMode: explorerParticleAimModeRef.current,
        }
      );
      const list = explorerParticlesRef.current;
      list.push(ball);
      if (list.length > MAX_EXPLORER_PARTICLES) {
        list.splice(0, list.length - MAX_EXPLORER_PARTICLES);
      }
      setExplorerParticleCount(list.length);
      dirtyRef.current = true;
    };

    throwVolleyParticlesRef.current = () => {
      const g = graphRef.current;
      const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const volley = spawnExplorerParticleVolley(
        g,
        safeU,
        [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
        [
          viewCamera.quaternion.x,
          viewCamera.quaternion.y,
          viewCamera.quaternion.z,
          viewCamera.quaternion.w,
        ],
        {
          speed: explorerThrowSpeedRef.current,
          radius: explorerBallRadiusRef.current,
          aimMode: explorerParticleAimModeRef.current,
        },
        8
      );
      const list = explorerParticlesRef.current;
      list.push(...volley);
      if (list.length > MAX_EXPLORER_PARTICLES) {
        list.splice(0, list.length - MAX_EXPLORER_PARTICLES);
      }
      setExplorerParticleCount(list.length);
      dirtyRef.current = true;
    };

    clearExplorerParticlesRef.current = () => {
      explorerParticlesRef.current = [];
      setExplorerParticleCount(0);
      dirtyRef.current = true;
    };

    const captureCurrentKeyframe = (): CameraKeyframe => {
      const g = graphRef.current;
      const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
      const uNode = g.universes[safeU];
      return {
        id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        universeId: uNode?.id,
        position: [viewCamera.position.x, viewCamera.position.y, viewCamera.position.z],
        quaternion: [
          viewCamera.quaternion.x,
          viewCamera.quaternion.y,
          viewCamera.quaternion.z,
          viewCamera.quaternion.w,
        ],
        target: [controls.target.x, controls.target.y, controls.target.z],
        room: safeU,
      };
    };
    captureKeyframeRef.current = captureCurrentKeyframe;

    const applyKeyframePose = (keyframe: CameraKeyframe, syncRoomState = true) => {
      const resolvedRoom = resolveKeyframeUniverseIndex(keyframe, graphRef.current);
      viewCamera.position.set(keyframe.position[0], keyframe.position[1], keyframe.position[2]);
      viewCamera.quaternion.set(
        keyframe.quaternion[0],
        keyframe.quaternion[1],
        keyframe.quaternion[2],
        keyframe.quaternion[3]
      );
      viewCamera.quaternion.normalize();
      viewCamera.updateMatrixWorld();
      controls.target.set(keyframe.target[0], keyframe.target[1], keyframe.target[2]);
      if (roomRef.current !== resolvedRoom) {
        roomRef.current = resolvedRoom;
        if (syncRoomState) setRoom(resolvedRoom);
      }
      overlayDirtyRef.current = true;
      dirtyRef.current = true;
    };
    applyKeyframeRef.current = (kf) => applyKeyframePose(kf, true);

    const renderViewportPasses = (includeOverlay: boolean) => {
      if (contextLost || renderer.getContext().isContextLost()) return;
      const useIso =
        appModeRef.current === 'catastrophe' &&
        catastropheIsoRef.current &&
        !isRenderingMovieRef.current;
      quad.material = getSpecializedMaterial(activeShapeIds, useIso);
      if (useIso) {
        const buf = uniforms.uResolution.value;
        const width = Math.max(1, Math.round(buf.x));
        const height = Math.max(1, Math.round(buf.y));
        if (isoTarget.width !== width || isoTarget.height !== height) {
          isoTarget.setSize(width, height);
        }
        syncIsoSceneUniforms(width, height);
        renderer.setRenderTarget(isoTarget);
        renderer.clear();
        renderer.render(quadScene, quadCamera);
        renderer.setRenderTarget(null);
        isoTargetPopulated = true;
        isoCompositeDirtyRef.current = false;
      } else {
        isoTargetPopulated = false;
        isoCompositeDirtyRef.current = false;
      }
      renderer.clear();
      renderer.render(useIso ? isoScene : quadScene, quadCamera);
      if (includeOverlay && appModeRef.current === 'explorer') {
        const g = graphRef.current;
        const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
        const showGuides = showOverlay3dRef.current;
        overlayGroup.visible = showGuides;

        if (showGuides && overlayDirtyRef.current) {
          const sel = workspaceSelectionRef.current;
          const tl = timelineRef.current;
          const cameraPathPolylines =
            tl.segments.length > 0 ? sampleTimelinePathInUniverse(tl, safeU, 24) : undefined;
          const keyframeMarkers =
            tl.keyframes.length > 0
              ? tl.keyframes
                  .map((kf, idx) => ({
                    idx,
                    uIdx: resolveKeyframeUniverseIndex(kf, g),
                    position: kf.position,
                  }))
                  .filter((item) => item.uIdx === safeU)
                  .map((item) => ({
                    position: item.position,
                    isStart: item.idx === 0,
                    isEnd: item.idx === tl.keyframes.length - 1 && tl.keyframes.length > 1,
                  }))
              : undefined;

          const highlight = getSelectedMouthHighlight(sel);
          syncWormholeOverlayGroup(overlayGroup, {
            graph: g,
            activeUniverseIndex: safeU,
            selectedWormholeId: highlight.wormholeId,
            selectedEnd: highlight.end,
            overlaps: overlapsRef.current,
            cameraPathPolylines,
            keyframeMarkers,
            palette: activeThemeRef.current.wormhole.overlay3d,
          });
          overlayDirtyRef.current = false;
        }

        let hasParticleTrails = false;
        if (explorerShowTrailsRef.current && explorerParticlesRef.current.length > 0) {
          const vertCount = syncWormholeParticleTrails(
            particleTrailsHandle,
            explorerParticlesRef.current,
            safeU,
            activeThemeRef.current.isDark
          );
          hasParticleTrails = vertCount > 0;
        } else {
          particleTrailsHandle.lines.visible = false;
        }

        if (showGuides || hasParticleTrails) {
          renderer.render(overlayScene, viewCamera);
        }
      }
    };

    renderMovieRef.current = async ({
      timeline: renderTimeline,
      durationSeconds,
      format,
      onProgress,
      signal,
    }) => {
      const savedPose = captureCurrentKeyframe();
      const dprScale = Math.min(window.devicePixelRatio || 1, 1.5);
      const { width, height } = computeRenderDimensions(
        (container.clientWidth || 1280) * dprScale,
        (container.clientHeight || 720) * dprScale,
        1920
      );

      isPlayingAnimRef.current = false;
      setIsPlayingAnim(false);
      isRenderingMovieRef.current = true;
      controls.enabled = false;
      keysDown.clear();

      try {
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        viewCamera.aspect = width / Math.max(height, 1);
        viewCamera.updateProjectionMatrix();
        uniforms.uResolution.value.set(width, height);

        const result = await renderWormholeMovie({
          sourceCanvas: renderer.domElement,
          width,
          height,
          durationSeconds,
          fps: 30,
          format,
          signal,
          renderFrameAt: (tNorm) => {
            const pose = sampleMultiverseTimeline(renderTimeline, tNorm);
            applyKeyframePose(pose, false);
            syncShaderUniforms();
            // Always exclude wireframe placement guides & path curves from rendered movies
            renderViewportPasses(false);
          },
          onProgress: (frame, total) => {
            onProgress(frame, total, width, height);
          },
        });
        return result;
      } finally {
        isRenderingMovieRef.current = false;
        controls.enabled = true;
        applySize();
        applyKeyframePose(savedPose, true);
        syncShaderUniforms();
        renderViewportPasses(true);
      }
    };

    let lastAnimUiSync = 0;
    let lastSolverUiSync = 0;

    const renderFrame = (time: number) => {
      if (disposed) return;
      frameId = requestAnimationFrame(renderFrame);

      if (contextLost || renderer.getContext().isContextLost()) {
        perfMonitorRef.current.markIdleOrPaused();
        return;
      }
      if (isRenderingMovieRef.current) {
        perfMonitorRef.current.markIdleOrPaused();
        return;
      }
      if (document.hidden) {
        perfMonitorRef.current.markIdleOrPaused();
        return;
      }

      const deltaSeconds = clamp((time - lastTime) / 1000, 0.001, 0.1);
      lastTime = time;

      const isCatastrophe = appModeRef.current === 'catastrophe';
      const shouldEnableControls =
        !isCatastrophe && !isRenderingMovieRef.current && !hexDragState;
      if (controls.enabled !== shouldEnableControls) {
        controls.enabled = shouldEnableControls;
      }

      if (!isCatastrophe && isPlayingAnimRef.current && timelineRef.current.segments.length > 0) {
        const dur = Math.max(0.5, durationSecRef.current);
        let nextT = animProgressRef.current + deltaSeconds / dur;
        let finished = false;

        if (nextT >= 1) {
          if (loopAnimRef.current) {
            nextT = nextT % 1;
          } else {
            nextT = 1;
            finished = true;
          }
        }
        animProgressRef.current = nextT;

        const pose = sampleMultiverseTimeline(timelineRef.current, nextT);
        applyKeyframePose(pose, true);

        if (finished) {
          isPlayingAnimRef.current = false;
          setIsPlayingAnim(false);
          setAnimProgress(1);
        } else if (time - lastAnimUiSync > 50) {
          lastAnimUiSync = time;
          setAnimProgress(nextT);
        }
      } else if (isCatastrophe) {
        // Dual-state smooth live inverse SDF solver: optimizer updates solverBestGraphRef while
        // visual catastropheGraphRef glides organically toward it via frame-rate independent damping.
        if (isSolvingRef.current && solverRef.current) {
          solverElapsedSecRef.current += deltaSeconds;
          const paceCfg = SOLVER_PACE_CONFIGS[solverPaceRef.current];
          const frameBudget = computeSolverFrameBudget(
            solverElapsedSecRef.current,
            solverPaceRef.current
          );
          const stepRes = solverRef.current.step(frameBudget);
          solverBestGraphRef.current = stepRes.bestGraph;

          const interp = interpolateCatastropheGraphs(
            catastropheGraphRef.current,
            stepRes.bestGraph,
            deltaSeconds,
            paceCfg.smoothSpeed
          );
          catastropheGraphRef.current = interp.graph;
          if (stepRes.improved || interp.maxDelta > 4e-4) {
            dirtyRef.current = true;
          }

          if (time - lastSolverUiSync >= 65) {
            lastSolverUiSync = time;
            setCatastropheGraph(interp.graph);
            setSolverFitError(stepRes.bestError);
            setSolverEvaluations(stepRes.evaluations);
          }
        } else if (solverSettlingRef.current && solverBestGraphRef.current) {
          // Graceful ~0.35s settle glide after clicking Stop before committing final exact best state
          solverSettleRemainingRef.current -= deltaSeconds;
          const paceCfg = SOLVER_PACE_CONFIGS[solverPaceRef.current];
          const targetGraph = solverBestGraphRef.current;
          const interp = interpolateCatastropheGraphs(
            catastropheGraphRef.current,
            targetGraph,
            deltaSeconds,
            paceCfg.settleSpeed
          );
          if (interp.maxDelta < 1.5e-3 || solverSettleRemainingRef.current <= 0) {
            catastropheGraphRef.current = targetGraph;
            solverSettlingRef.current = false;
            solverSettleRemainingRef.current = 0;
            solverBestGraphRef.current = null;
            setCatastropheGraph(targetGraph);
          } else {
            catastropheGraphRef.current = interp.graph;
            if (time - lastSolverUiSync >= 65) {
              lastSolverUiSync = time;
              setCatastropheGraph(interp.graph);
            }
          }
          dirtyRef.current = true;
        }

        // Step animated Desmos-style math parameters (for 3×3 View Projection & placed equations)
        const currentMathParams = mathParametersRef.current;
        if (currentMathParams.some((p) => p.animated)) {
          let anyParamUpdated = false;
          const nextParams = currentMathParams.map((p) => {
            if (!p.animated) return p;
            const span = Math.max(p.max - p.min, 1e-4);
            const isFullCircle = span >= 6.15 && p.min <= -3.0 && p.max >= 3.0;
            let dir: 1 | -1 = mathParamAnimDirRef.current[p.name] ?? 1;
            let nextVal = p.value + dir * p.speed * deltaSeconds;
            if (isFullCircle) {
              if (nextVal > p.max) nextVal = p.min + ((nextVal - p.min) % span);
              else if (nextVal < p.min) nextVal = p.max - ((p.min - nextVal) % span);
            } else {
              if (nextVal >= p.max) {
                nextVal = p.max;
                dir = -1;
              } else if (nextVal <= p.min) {
                nextVal = p.min;
                dir = 1;
              }
              mathParamAnimDirRef.current[p.name] = dir;
            }
            anyParamUpdated = true;
            return { ...p, value: nextVal };
          });
          if (anyParamUpdated) {
            mathParametersRef.current = nextParams;
            const nextValMap = parameterValuesMap(nextParams);
            mathParamValuesRef.current = nextValMap;
            const nextEval = evaluateViewProjection(
              compiledViewProjRef.current,
              nextValMap,
              lastValidViewProjRef.current.mat,
              lastValidViewProjRef.current.inv
            );
            if (!nextEval.hasErrors && !nextEval.isSingular) {
              lastValidViewProjRef.current = { mat: nextEval.mat, inv: nextEval.inv };
            }
            evaluatedViewProjRef.current = nextEval;
            dirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
            telemetryDirtyRef.current = true;
            if (time - lastSolverUiSync >= 45) {
              lastSolverUiSync = time;
              setMathParameters(nextParams);
            }
          }
        }

        // Step lightweight CPU particles & redraw 2D trail overlay independently of shader dirty state
        const list = particlesRef.current;
        let particlesMoved = false;
        if (particlesRunningRef.current && list.length > 0) {
          const prevCount = list.length;
          const forceSrc = particleForceSourceRef.current;
          const useEqForce =
            forceSrc !== 'sdf-only' && matrixEquationsRef.current.length > 0;
          stepCatastropheParticles(list, catastropheGraphRef.current, {
            dtSeconds: deltaSeconds,
            speedScale: particleSpeedRef.current,
            damping: particleDampingRef.current,
            includeSdfField: forceSrc !== 'equations-only',
            extraFieldAt: useEqForce
              ? (px, py) =>
                  evalMatrixEquationsField2D(
                    matrixEquationsRef.current,
                    compiledEquationsRef.current,
                    mathParamValuesRef.current,
                    px,
                    py
                  )
              : undefined,
          });
          if (list.length !== prevCount) {
            setParticleCount(list.length);
            if (list.length === 0 && !pointerHoveringCatastrophe) {
              setCatastropheReadout(null);
            }
          }
          if (!pointerHoveringCatastrophe && !slingshotState && list.length > 0 && time - lastCatastropheHudUpdate >= 65) {
            lastCatastropheHudUpdate = time;
            const latest = list[list.length - 1];
            const regimeId =
              catastropheGraphRef.current.universes[latest.universeIdx]?.id ?? `R${latest.universeIdx}`;
            setCatastropheReadout({
              source: 'particle',
              worldX: latest.x,
              worldY: latest.y,
              driftX: latest.vx,
              driftY: latest.vy,
              regimeId,
            });
          }
          particlesMoved = true;
        }

        if (catastropheIsoRef.current) {
          // Feature 3: Smooth 150ms Hover-to-Solo layer opacity tween
          const hoveredLayer = hoveredIsoLayerRef.current;
          const opacities = isoLayerOpacityRef.current;
          const opacityStep = Math.min(1, deltaSeconds / 0.15);
          let opacityChanged = false;
          for (let i = 0; i < ISO_LAYERS.length; i++) {
            const target = hoveredLayer !== null && hoveredLayer !== i ? 0.15 : 1.0;
            const cur = opacities[i] ?? 1.0;
            const diff = target - cur;
            if (Math.abs(diff) > 0.002) {
              opacities[i] =
                Math.abs(diff) <= opacityStep ? target : cur + Math.sign(diff) * opacityStep;
              opacityChanged = true;
            } else if (cur !== target) {
              opacities[i] = target;
              opacityChanged = true;
            }
          }
          if (opacityChanged) {
            isoCompositeDirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
          }
          if (isoRayDirtyRef.current) {
            isoRayDirtyRef.current = false;
            recomputeIsoRays();
            particleOverlayDirtyRef.current = true;
          }
          if (
            isoRayModeRef.current === 'inverse' &&
            isoActiveRaysRef.current.length > 0 &&
            !isRenderingMovieRef.current
          ) {
            particleOverlayDirtyRef.current = true;
          }
        }

        const needsStartupProbe = perfMonitorRef.current.needsStartupProbeFrame();
        const needsShaderPass = dirtyRef.current || needsStartupProbe;

        if (particlesMoved || particleOverlayDirtyRef.current || needsShaderPass || slingshotState) {
          renderParticleOverlay();
          particleOverlayDirtyRef.current = false;
        }

        if (!needsShaderPass) {
          if (
            catastropheIsoRef.current &&
            isoCompositeDirtyRef.current &&
            isoTargetPopulated &&
            !isRenderingMovieRef.current
          ) {
            isoCompositeDirtyRef.current = false;
            syncIsoSceneUniforms(isoTarget.width, isoTarget.height);
            renderer.clear();
            renderer.render(isoScene, quadCamera);
            if (mathHudOpenRef.current && telemetryDirtyRef.current) {
              lastMathHudUpdate = time;
              telemetryDirtyRef.current = false;
              evaluateMathTelemetryAtCurrentHex();
            }
            return;
          }
          if (mathHudOpenRef.current && telemetryDirtyRef.current) {
            lastMathHudUpdate = time;
            telemetryDirtyRef.current = false;
            evaluateMathTelemetryAtCurrentHex();
          }
          perfMonitorRef.current.markIdleOrPaused();
          return;
        }
      } else {
        if (particleOverlayDirtyRef.current) {
          renderParticleOverlay();
          particleOverlayDirtyRef.current = false;
        }
        const kbMoved = handleKeyboardInput(deltaSeconds);
        const moved = controls.update();
        transitIfInside();

        let explorerBallsMoved = false;
        const ballList = explorerParticlesRef.current;
        if (explorerParticlesRunningRef.current && ballList.length > 0) {
          const prevBallCount = ballList.length;
          stepWormholeParticles3D(ballList, graphRef.current, {
            dtSeconds: deltaSeconds,
            speedScale: explorerSimSpeedRef.current,
            damping: explorerParticleDampingRef.current,
          });
          if (ballList.length !== prevBallCount) {
            setExplorerParticleCount(ballList.length);
          }
          explorerBallsMoved = true;
        }

        const needsStartupProbe = perfMonitorRef.current.needsStartupProbeFrame();
        if (!moved && !kbMoved && !explorerBallsMoved && !dirtyRef.current && !needsStartupProbe) {
          if (mathHudOpenRef.current && telemetryDirtyRef.current) {
            lastMathHudUpdate = time;
            telemetryDirtyRef.current = false;
            evaluateMathTelemetryAtCurrentHex();
          }
          perfMonitorRef.current.markIdleOrPaused();
          return;
        }
      }

      dirtyRef.current = false;

      syncShaderUniforms();
      renderViewportPasses(true);

      if (
        mathHudOpenRef.current &&
        (telemetryDirtyRef.current || time - lastMathHudUpdate >= 90)
      ) {
        lastMathHudUpdate = time;
        telemetryDirtyRef.current = false;
        evaluateMathTelemetryAtCurrentHex();
      }

      if (perfMonitorRef.current.recordRenderedFrame(time, qualityRef.current)) {
        qualityRef.current = MIN_QUALITY;
        applySize();
        setQuality(MIN_QUALITY);
      }

      if (!isCatastrophe && time - lastHudTime > 120) {
        lastHudTime = time;
        const g = buildRenderGraph();
        const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
        const nearest = findNearestMouthInUniverse(g, safeU, [
          viewCamera.position.x,
          viewCamera.position.y,
          viewCamera.position.z,
        ]);
        const distance = nearest ? nearest.distance : 0;
        const gap = nearest ? nearest.gap : 0;
        const next = {
          x: viewCamera.position.x,
          y: viewCamera.position.y,
          z: viewCamera.position.z,
          distance,
          gap,
        };
        setHud((prev) => {
          if (
            Math.abs(prev.x - next.x) < 0.005 &&
            Math.abs(prev.y - next.y) < 0.005 &&
            Math.abs(prev.z - next.z) < 0.005 &&
            Math.abs(prev.distance - next.distance) < 0.005 &&
            Math.abs(prev.gap - next.gap) < 0.005
          ) {
            return prev;
          }
          return next;
        });
      }
    };
    frameId = requestAnimationFrame(renderFrame);

    const resizeObserver = new ResizeObserver(() => {
      if (!isRenderingMovieRef.current) applySize();
    });
    resizeObserver.observe(container);

    // Synchronize layer indices back into React graph state whenever SkyArrayManager changes
    const syncGraphLayersToState = (
      updatedUniverseId?: string,
      patch?: Partial<UniverseNode>
    ) => {
      setGraph((prev) => ({
        ...prev,
        universes: prev.universes.map((u) => {
          const base = { ...u, textureLayer: skyArrayManager.getLayerIndex(u.id) };
          if (updatedUniverseId && u.id === updatedUniverseId && patch) {
            return { ...base, ...patch };
          }
          return base;
        }),
      }));
      dirtyRef.current = true;
    };

    const setSkyMeta = (universeId: string, patch: Partial<UniverseSkyMeta>) => {
      setSkyMetaById((prev) => ({
        ...prev,
        [universeId]: {
          fileLabel: prev[universeId]?.fileLabel ?? null,
          isLoading: prev[universeId]?.isLoading ?? false,
          error: prev[universeId]?.error ?? null,
          ...patch,
        },
      }));
    };

    const onUploadUniverseSky = async (universeId: string, file: File) => {
      const seq = (loadSeqById.get(universeId) ?? 0) + 1;
      loadSeqById.set(universeId, seq);
      setSkyMeta(universeId, { isLoading: true, error: null });

      const prevUrl = objectUrls.get(universeId);
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
        objectUrls.delete(universeId);
      }

      const kind = await detectSkyFileKind(file);
      if (disposed || loadSeqById.get(universeId) !== seq) return;

      if (kind === 'hdr' || kind === 'exr') {
        try {
          const maxTexSize = renderer.capabilities.maxTextureSize || 4096;
          const texture = await loadHdriTexture(file, kind, maxTexSize);
          if (disposed || loadSeqById.get(universeId) !== seq) {
            texture.dispose();
            return;
          }
          const layerPixels = packDataTextureToHalfFloatLayer(
            texture,
            skyArrayManager.getLayerWidth(),
            skyArrayManager.getLayerHeight()
          );
          texture.dispose();
          skyArrayManager.setLayer(universeId, layerPixels);
          skyVersion += 1;
          setSkyMeta(universeId, { fileLabel: file.name, isLoading: false, error: null });
          syncGraphLayersToState(universeId, { isHdr: true, skyMode: 'texture' });
        } catch (err) {
          if (disposed || loadSeqById.get(universeId) !== seq) return;
          const msg = err instanceof Error ? err.message : 'Failed to parse HDRI file.';
          setSkyMeta(universeId, { isLoading: false, error: msg });
        }
        return;
      }

      const url = URL.createObjectURL(file);
      objectUrls.set(universeId, url);
      const image = new Image();
      image.onload = () => {
        URL.revokeObjectURL(url);
        if (objectUrls.get(universeId) === url) objectUrls.delete(universeId);
        if (disposed || loadSeqById.get(universeId) !== seq) return;
        const layerPixels = packImageToHalfFloatLayer(
          image,
          skyArrayManager.getLayerWidth(),
          skyArrayManager.getLayerHeight()
        );
        skyArrayManager.setLayer(universeId, layerPixels);
        skyVersion += 1;
        setSkyMeta(universeId, { fileLabel: file.name, isLoading: false, error: null });
        syncGraphLayersToState(universeId, { isHdr: false, skyMode: 'texture' });
      };
      image.onerror = () => {
        URL.revokeObjectURL(url);
        if (objectUrls.get(universeId) === url) objectUrls.delete(universeId);
        if (disposed || loadSeqById.get(universeId) !== seq) return;
        setSkyMeta(universeId, {
          isLoading: false,
          error: 'Could not decode image. Use .hdr, .exr, .png, .jpg, or .webp.',
        });
      };
      image.src = url;
    };
    uploadUniverseSkyRef.current = (id, file) => {
      void onUploadUniverseSky(id, file);
    };

    const clearUniverseSky = (universeId: string) => {
      loadSeqById.set(universeId, (loadSeqById.get(universeId) ?? 0) + 1);
      skyArrayManager.removeLayer(universeId);
      skyVersion += 1;
      const prevUrl = objectUrls.get(universeId);
      if (prevUrl) {
        URL.revokeObjectURL(prevUrl);
        objectUrls.delete(universeId);
      }
      setSkyMeta(universeId, { fileLabel: null, isLoading: false, error: null });
      syncGraphLayersToState(universeId, { isHdr: false, skyMode: 'grid' });
    };
    clearUniverseSkyRef.current = clearUniverseSky;

    const clearAllSkies = (keepIds?: Set<string>) => {
      for (const id of Array.from(loadSeqById.keys())) {
        if (keepIds?.has(id)) continue;
        loadSeqById.set(id, (loadSeqById.get(id) ?? 0) + 1);
        skyArrayManager.removeLayer(id);
        const url = objectUrls.get(id);
        if (url) {
          URL.revokeObjectURL(url);
          objectUrls.delete(id);
        }
      }
      // Also check any universe ID currently in graph
      for (const u of graphRef.current.universes) {
        if (keepIds?.has(u.id)) continue;
        skyArrayManager.removeLayer(u.id);
      }
      skyVersion += 1;
      setSkyMetaById((prev) => {
        if (!keepIds || keepIds.size === 0) return {};
        const next: Record<string, UniverseSkyMeta> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (keepIds.has(k)) next[k] = v;
        }
        return next;
      });
      dirtyRef.current = true;
    };
    clearAllSkiesRef.current = clearAllSkies;

    return () => {
      disposed = true;
      unsubscribePoly();
      renderAbortRef.current?.abort();
      renderAbortRef.current = null;
      isPlayingAnimRef.current = false;
      isRenderingMovieRef.current = false;
      captureKeyframeRef.current = () => null;
      applyKeyframeRef.current = () => {};
      renderMovieRef.current = null;
      uploadUniverseSkyRef.current = () => {};
      clearUniverseSkyRef.current = () => {};
      clearAllSkiesRef.current = () => {};
      applySizeRef.current = () => {};
      centerDirectRef.current = () => {};
      frameRef.current = () => {};
      frameMouthRef.current = () => {};
      enterThroatRef.current = () => {};
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      renderer.domElement.removeEventListener('touchmove', onCanvasTouchMove);
      renderer.domElement.removeEventListener('pointerdown', onCatastrophePointerDown, {
        capture: true,
      });
      renderer.domElement.removeEventListener('pointermove', onCatastrophePointerMove);
      renderer.domElement.removeEventListener('pointerleave', onCatastrophePointerLeave);
      renderer.domElement.removeEventListener('pointerup', onCatastrophePointerUp);
      renderer.domElement.removeEventListener('pointercancel', onCatastrophePointerUp);
      renderer.domElement.removeEventListener('contextmenu', onCatastropheContextMenu);
      renderer.domElement.removeEventListener('dblclick', onCatastropheDoubleClick);
      renderer.domElement.removeEventListener('wheel', onCatastropheWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      controls.dispose();
      disposeSpecializedMaterials();
      isoMaterial.dispose();
      isoUpperMaterial.dispose();
      isoRiemannFlatMat.dispose();
      isoRiemannFoldMat.dispose();
      isoRiemannGeo.dispose();
      isoTarget.dispose();
      quad.geometry.dispose();
      disposeOverlayGroup(overlayGroup);
      particleTrailsHandle.dispose();
      universeDataTex.dispose();
      mouthDataTex.dispose();
      (uniforms.uPolyData.value as THREE.DataTexture | null)?.dispose();
      gridOverrideTex.dispose();
      particleDataTex.dispose();
      skyArrayManager.dispose();
      for (const url of objectUrls.values()) {
        URL.revokeObjectURL(url);
      }
      objectUrls.clear();
      staticOverlayCanvas.width = 0;
      staticOverlayCanvas.height = 0;
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    applySizeRef.current();
  }, [quality]);

  const handleMutateGraph = (updater: (prev: MultiverseGraph) => MultiverseGraph) => {
    setActivePreset('custom');
    setGraph(updater);
  };

  const handleSelectPreset = (nextPreset: MultiversePresetId) => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes([]);
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
    clearAllSkiesRef.current(new Set(['A', 'B']));
    const nextGraph = applyThemeToMultiverseGraph(
      createInitialGraph(nextPreset, graphRef.current),
      activeThemeRef.current
    );
    graphRef.current = nextGraph;
    setGraph(nextGraph);
    setActivePreset(nextPreset);
    setWorkspaceSelection({ type: 'universe', id: nextGraph.universes[0]?.id ?? 'A' });
    roomRef.current = 0;
    setRoom(0);
    overlayDirtyRef.current = true;
    frameRef.current();
  };

  const handleImportGraph = (
    nextGraph: MultiverseGraph,
    importedKeyframes: SerializedCameraKeyframe[]
  ) => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    clearAllSkiesRef.current();
    graphRef.current = nextGraph;
    setGraph(nextGraph);
    setKeyframes(importedKeyframes);
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
    setActivePreset('custom');
    setWorkspaceSelection(
      nextGraph.universes[0] ? { type: 'universe', id: nextGraph.universes[0].id } : null
    );
    roomRef.current = 0;
    setRoom(0);
    overlayDirtyRef.current = true;
    if (importedKeyframes.length > 0) {
      applyKeyframeRef.current(importedKeyframes[0]);
    } else {
      frameRef.current();
    }
  };

  const handleTeleportToUniverse = (universeIndex: number) => {
    const clamped = clamp(universeIndex, 0, Math.max(0, graph.universes.length - 1));
    roomRef.current = clamped;
    setRoom(clamped);
    overlayDirtyRef.current = true;
    frameRef.current();
  };

  const handleResetCamera = () => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    roomRef.current = 0;
    setRoom(0);
    overlayDirtyRef.current = true;
    centerDirectRef.current();
  };

  const resetAll = () => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes([]);
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
    clearAllSkiesRef.current();
    const fresh = applyThemeToMultiverseGraph(
      createInitialGraph('classic-binary'),
      activeThemeRef.current
    );
    graphRef.current = fresh;
    setGraph(fresh);
    setActivePreset('classic-binary');
    setWorkspaceSelection({ type: 'universe', id: 'A' });
    setMaxSteps(DEFAULT_STEPS);
    setMaxCrossings(DEFAULT_MAX_CROSSINGS);
    perfMonitorRef.current.reset();
    qualityRef.current = DEFAULT_QUALITY;
    setQuality(DEFAULT_QUALITY);
    roomRef.current = 0;
    setRoom(0);
    clearExplorerParticlesRef.current();
    setExplorerPlaceParticles(false);
    overlayDirtyRef.current = true;
    centerDirectRef.current();
  };

  const handleSelectPalette = (paletteId: string) => {
    const nextTheme = getPaletteTheme(paletteId);
    setActivePaletteId(nextTheme.id);
    setActivePopover(null);
    setGraph((prev) => applyThemeToMultiverseGraph(prev, nextTheme));
  };

  const singleWormhole = graph.wormholes.length === 1 ? graph.wormholes[0] : null;

  const updateWormholeById = (
    wormholeId: string,
    updater: (wh: WormholeEdge) => WormholeEdge
  ) => {
    setActivePreset('custom');
    setGraph((prev) => ({
      ...prev,
      wormholes: prev.wormholes.map((wh) => (wh.id === wormholeId ? updater(wh) : wh)),
    }));
  };

  const updateUniverseField = (universeId: string, patch: Partial<UniverseNode>) => {
    setGraph((prev) => ({
      ...prev,
      universes: prev.universes.map((u) => (u.id === universeId ? { ...u, ...patch } : u)),
    }));
  };

  const handleQuickAddUniverse = () => {
    const baseNode = createDefaultUniverseNode(graph.universes);
    const pairs = activeTheme.wormhole.universeGridPairs;
    const pair = pairs.length > 0 ? pairs[graph.universes.length % pairs.length] : null;
    const node: UniverseNode = pair
      ? { ...baseNode, gridVerticalColor: pair.verticalColor, gridHorizontalColor: pair.horizontalColor }
      : baseNode;
    handleMutateGraph((prev) => ({
      ...prev,
      universes: [...prev.universes, node],
    }));
    setWorkspaceSelection({ type: 'universe', id: node.id });
  };

  const handleQuickAddWormhole = () => {
    if (graph.universes.length === 0) return;
    const uA = graph.universes[safeRoomIndex]?.id ?? graph.universes[0].id;
    const uB = graph.universes[(safeRoomIndex + 1) % graph.universes.length]?.id ?? uA;
    const wh = createDefaultWormholeEdge(graph, uA, uB, 0, DEFAULT_GRAVITY);
    handleMutateGraph((prev) => ({
      ...prev,
      wormholes: [...prev.wormholes, wh],
    }));
    setWorkspaceSelection({ type: 'wormhole', id: wh.id, end: 'A' });
  };

  const handleChangeActivePopover = (nextId: string | null) => {
    if (nextId === 'shapes') {
      setShapeBrowserOpen(true);
      setActivePopover(null);
      return;
    }
    if (nextId === 'animate') {
      setAnimatePopoverOpen(true);
    }
    setActivePopover(nextId);
  };

  const handleAddKeyframe = () => {
    const pose = captureKeyframeRef.current();
    if (!pose) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes((prev) => [...prev, pose]);
    animProgressRef.current = 1;
    setAnimProgress(1);
    setRenderNotice(null);
  };

  const handleGenerateAutoTour = () => {
    const tour = generateMultiverseTourKeyframes(graphRef.current, roomRef.current);
    if (tour.length === 0) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes(tour);
    const recommendedDuration = clamp(Math.max(4, tour.length * 2.5), 4, 30);
    setDurationSec(recommendedDuration);
    setDurationInput(String(recommendedDuration));
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
    applyKeyframeRef.current(tour[0]);
  };

  const handleUpdateKeyframe = (index: number) => {
    const pose = captureKeyframeRef.current();
    if (!pose) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes((prev) =>
      prev.map((kf, i) => (i === index ? { ...pose, id: kf.id ?? pose.id } : kf))
    );
    setRenderNotice(null);
  };

  const handleMoveKeyframe = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= keyframes.length) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(targetIdx, 0, item);
      return next;
    });
    setRenderNotice(null);
  };

  const handleDeleteKeyframe = (index: number) => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes((prev) => prev.filter((_, i) => i !== index));
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
  };

  const handleJumpToKeyframe = (index: number) => {
    const kf = keyframes[index];
    if (!kf) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    const tPos =
      index === 0
        ? 0
        : index === keyframes.length - 1
          ? 1
          : timeline.segments[index]?.tStart ?? index / Math.max(1, keyframes.length - 1);
    animProgressRef.current = tPos;
    setAnimProgress(tPos);
    applyKeyframeRef.current(kf);
  };

  const handleClearKeyframes = () => {
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    setKeyframes([]);
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
  };

  const handleTogglePlay = () => {
    if (timeline.segments.length === 0 || renderStatus?.active) return;
    if (isPlayingAnimRef.current) {
      isPlayingAnimRef.current = false;
      setIsPlayingAnim(false);
      return;
    }
    if (animProgressRef.current >= 0.999) {
      animProgressRef.current = 0;
      setAnimProgress(0);
    }
    const pose = sampleMultiverseTimeline(timeline, animProgressRef.current);
    applyKeyframeRef.current(pose);
    isPlayingAnimRef.current = true;
    setIsPlayingAnim(true);
  };

  const handleScrub = (nextT: number) => {
    if (timeline.segments.length === 0 || renderStatus?.active) return;
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    const clamped = clamp(nextT, 0, 1);
    animProgressRef.current = clamped;
    setAnimProgress(clamped);
    const pose = sampleMultiverseTimeline(timeline, clamped);
    applyKeyframeRef.current(pose);
  };

  const handleCancelRender = () => {
    renderAbortRef.current?.abort();
  };

  const handleRenderMovie = async () => {
    if (timeline.segments.length === 0 || !renderMovieRef.current || renderStatus?.active) return;

    const safeDuration = clamp(Number.isFinite(durationSec) ? durationSec : 6, 0.5, 60);
    setDurationSec(safeDuration);
    setRenderNotice(null);

    const abortController = new AbortController();
    renderAbortRef.current = abortController;
    const estimatedTotal = Math.max(2, Math.round(safeDuration * 30));

    setRenderStatus({
      active: true,
      frame: 0,
      total: estimatedTotal,
      width: 0,
      height: 0,
      format: movieFormat,
    });

    try {
      const result = await renderMovieRef.current({
        timeline,
        durationSeconds: safeDuration,
        format: movieFormat,
        signal: abortController.signal,
        onProgress: (frame, total, width, height) => {
          setRenderStatus({
            active: true,
            frame,
            total,
            width,
            height,
            format: movieFormat,
          });
        },
      });

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `wormhole-${interpMode}-${safeDuration}s-${stamp}.${result.extension}`;
      downloadVideoBlob(result.blob, filename);

      const fallbackNote =
        result.extension !== movieFormat
          ? ` (exported as .${result.extension.toUpperCase()} for browser compatibility)`
          : '';
      setRenderNotice({
        kind: 'success',
        text: `Downloaded ${result.totalFrames} frames (${result.width}×${result.height} @ ${result.fps}fps)${fallbackNote}`,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setRenderNotice({ kind: 'error', text: 'Movie render cancelled.' });
      } else {
        const message = err instanceof Error ? err.message : 'Failed to render movie.';
        setRenderNotice({ kind: 'error', text: message });
      }
    } finally {
      renderAbortRef.current = null;
      setRenderStatus(null);
    }
  };

  const safeRoomIndex = clamp(room, 0, Math.max(0, graph.universes.length - 1));
  const activeUniverse = graph.universes[safeRoomIndex] ?? graph.universes[0];
  const quickUniverses =
    graph.universes.length <= 2 ? graph.universes : activeUniverse ? [activeUniverse] : [];

  const clearance = hud.gap;
  const hasReadyTimeline = keyframes.length >= 2 && timeline.segments.length > 0;
  const routeChainLabel = useMemo(() => {
    if (timeline.universeSequence.length === 0) return '';
    return timeline.universeSequence
      .map((uIdx) => graph.universes[uIdx]?.id ?? `U${uIdx + 1}`)
      .join(' → ');
  }, [timeline.universeSequence, graph.universes]);
  const isRenderingMovie = Boolean(renderStatus?.active);
  const showControlsOverlay = isUiVisible && !isRenderingMovie;

  // Clear virtual stick output and drag-fade state whenever UI hides or movie rendering begins
  useEffect(() => {
    if (!showControlsOverlay) {
      virtualStickRef.current = { moveX: 0, moveZ: 0, lookYaw: 0, moveY: 0 };
      setDraggingControlId(null);
    }
  }, [showControlsOverlay]);

  const dragFadeContextValue = useMemo(
    () => ({
      draggingControlId,
      isDraggingValue: draggingControlId !== null,
      setDraggingControl: setDraggingControlId,
    }),
    [draggingControlId]
  );

  const explorerDebugLines = useMemo<string[]>(() => {
    if (singleWormhole) {
      return [
        `uMouth (${singleWormhole.mouthA.position[0].toFixed(2)}, ${singleWormhole.mouthA.position[1].toFixed(2)}, ${singleWormhole.mouthA.position[2].toFixed(2)}, ${singleWormhole.radius.toFixed(2)})`,
        `shape ${(WORMHOLE_SHAPES[singleWormhole.shape]?.label ?? 'sphere').toLowerCase()} (${singleWormhole.scale[0].toFixed(2)}×${singleWormhole.scale[1].toFixed(2)}×${singleWormhole.scale[2].toFixed(2)}) · g ${singleWormhole.gravityRatio.toFixed(2)} · steps ${Math.round(maxSteps)} · bounces ${Math.round(maxCrossings)}`,
      ];
    }
    return [
      `multiverse ${graph.universes.length}U · ${graph.wormholes.length}W · active ${activeUniverse?.name ?? '—'}`,
      `steps ${Math.round(maxSteps)} · bounces ${Math.round(maxCrossings)}`,
    ];
  }, [singleWormhole, graph.universes.length, graph.wormholes.length, activeUniverse?.name, maxSteps, maxCrossings]);

  const avgGravity =
    graph.wormholes.length > 0
      ? graph.wormholes.reduce((sum, w) => sum + w.gravityRatio, 0) / graph.wormholes.length
      : DEFAULT_GRAVITY;

  const isCatastropheMode = appMode === 'catastrophe';

  const stopCatastropheSolver = (graceful: boolean = false) => {
    const finalBest = solverRef.current?.getBestGraph() ?? solverBestGraphRef.current;
    if (isSolvingRef.current || solverRef.current) {
      isSolvingRef.current = false;
      solverRef.current = null;
      setIsSolving(false);
    }
    if (graceful && finalBest) {
      solverBestGraphRef.current = finalBest;
      solverSettlingRef.current = true;
      solverSettleRemainingRef.current = 0.35;
      dirtyRef.current = true;
    } else {
      solverSettlingRef.current = false;
      solverSettleRemainingRef.current = 0;
      solverBestGraphRef.current = null;
    }
  };

  const handleSwitchAppMode = (nextMode: 'explorer' | 'catastrophe') => {
    setActivePopover(null);
    if (nextMode === appMode) return;
    if (nextMode === 'catastrophe' && isPlayingAnimRef.current) {
      isPlayingAnimRef.current = false;
      setIsPlayingAnim(false);
    }
    if (nextMode === 'explorer') {
      stopCatastropheSolver(false);
      setCatastropheSpreadsheetOpen(false);
    }
    appModeRef.current = nextMode;
    setAppMode(nextMode);
    telemetryDirtyRef.current = true;
    overlayDirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleChangeMetricState = (next: CatastropheMetricState) => {
    if (next.solverMode === 'metric' && metricStateRef.current.solverMode !== 'metric') {
      stopCatastropheSolver(false);
      setCatastropheSpreadsheetOpen(false);
      setCatastropheProbe(null);
      setCatastropheReadout(null);
    }
    metricStateRef.current = next;
    setMetricState(next);
    telemetryDirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleRecenterMathCursor = () => {
    if (appModeRef.current === 'catastrophe') {
      telemetryWorldRef.current = [...controlCenterRef.current];
    } else {
      telemetryNdcRef.current = [0, 0];
    }
    telemetryDirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleSelectCatastrophePreset = (preset: CatastropheLabPresetId) => {
    stopCatastropheSolver(false);
    const nextGraph = createCatastropheLabGraph(preset);
    const meta = CATASTROPHE_PRESETS.find((p) => p.id === preset);
    catastropheGraphRef.current = nextGraph;
    setCatastrophePreset(preset);
    setCatastropheGraph(nextGraph);
    setSelectedGeneratorId(nextGraph.wormholes[0]?.id ?? null);
    if (meta) {
      setAxisDomains({
        x: { ...meta.xAxis },
        y: { ...meta.yAxis },
      });
    }
    setOrthoScale(4.0);
    setControlCenter([0, 0]);
    particlesRef.current = [];
    particleBurstIndexRef.current = 0;
    setParticleCount(0);
    setCatastropheReadout(null);
    setSolverFitError(null);
    setSolverEvaluations(0);
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleCreateBlankCatastropheSetup = () => {
    stopCatastropheSolver(false);
    const nextGraph = createBlankCatastropheLabGraph();
    catastropheGraphRef.current = nextGraph;
    setCatastrophePreset('custom');
    setCatastropheGraph(nextGraph);
    setSelectedGeneratorId(null);
    setAxisDomains(createBlankAxisDomains());
    setOrthoScale(4.0);
    setControlCenter([0, 0]);
    setControlGridDensity(1.5);
    particlesRef.current = [];
    particleBurstIndexRef.current = 0;
    setParticleCount(0);
    clearTargetVectorGrid(targetGridRef.current);
    targetGridVersionRef.current += 1;
    setPaintedCellCount(0);
    setExcludedPaintedCellCount(0);
    setCatastropheReadout(null);
    setSolverFitError(null);
    setSolverEvaluations(0);
    setViewProjection(createDefaultViewProjectionState());
    setMatrixEquations([]);
    setSelectedEquationId(null);
    setMathParameters([]);
    setParticleForceSource('combined');
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  // Spatial 3×3 Matrix Equation & View Projection handlers
  const handleChangeViewProjection = (next: ViewProjectionState) => {
    setViewProjection(next);
    dirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const activeMatrixEditor = useMemo<{
    target: MatrixEditorTarget;
    initialCells: MatrixExprs;
  } | null>(() => {
    if (!matrixEditorRequest) return null;
    const dims = { rows: 3, cols: 3 };
    if (matrixEditorRequest.host === 'view-projection') {
      return {
        target: {
          host: 'view-projection',
          title: 'View Projection',
          dims,
          allowCoords: false,
          defaultLabels: getDefaultAxisLabels('view-projection', dims),
          labels: resolveAxisLabels(
            'view-projection',
            dims,
            viewProjection.rowLabels,
            viewProjection.colLabels
          ),
        },
        initialCells: toMatrixExprs(viewProjection.entries),
      };
    }
    const eq = matrixEquations.find((e) => e.id === matrixEditorRequest.equationId);
    if (!eq) return null;
    return {
      target: {
        host: 'matrix-equation',
        equationId: eq.id,
        title: eq.name,
        dims,
        allowCoords: true,
        defaultLabels: getDefaultAxisLabels('matrix-equation', dims),
        labels: resolveAxisLabels('matrix-equation', dims, eq.rowLabels, eq.colLabels),
      },
      initialCells: toMatrixExprs(eq.matrix),
    };
  }, [matrixEditorRequest, viewProjection, matrixEquations]);

  const handleApplyMatrixEditor = (
    nextCells: MatrixExprs,
    nextLabels: MatrixAxisLabels
  ) => {
    if (!matrixEditorRequest) return;
    const nextMatrix = toMatrix3x3Exprs(nextCells);
    if (matrixEditorRequest.host === 'view-projection') {
      const persisted = getPersistedAxisLabels(
        'view-projection',
        nextLabels.rows,
        nextLabels.cols
      );
      handleChangeViewProjection({
        preset: 'custom',
        entries: nextMatrix,
        ...(persisted.rowLabels ? { rowLabels: persisted.rowLabels } : {}),
        ...(persisted.colLabels ? { colLabels: persisted.colLabels } : {}),
      });
    } else {
      const persisted = getPersistedAxisLabels(
        'matrix-equation',
        nextLabels.rows,
        nextLabels.cols
      );
      handleUpdateEquation(matrixEditorRequest.equationId, (prev) => {
        const next: PlacedMatrixEquation = {
          ...prev,
          matrix: nextMatrix,
        };
        if (persisted.rowLabels) next.rowLabels = persisted.rowLabels;
        else delete next.rowLabels;
        if (persisted.colLabels) next.colLabels = persisted.colLabels;
        else delete next.colLabels;
        return next;
      });
    }
    setMatrixEditorRequest(null);
  };

  const handleSelectViewProjectionPreset = (preset: Exclude<ViewProjectionPresetId, 'custom'>) => {
    const meta = VIEW_PROJECTION_PRESETS.find((p) => p.id === preset);
    if (!meta) return;
    setViewProjection((prev) => ({
      ...prev,
      preset: meta.id,
      entries: cloneMatrix3x3Exprs(meta.entries),
    }));
    if (meta.defaultParams) {
      const defaults = meta.defaultParams;
      setMathParameters((prev) => {
        const compiled = compileViewProjection(meta.entries);
        const discovered = new Set<string>(compiled.symbols);
        for (const c of compiledEquationsRef.current.values()) {
          for (const s of c.symbols) discovered.add(s);
        }
        for (const expr of graphExpressionsRef.current) {
          collectGraphRowFreeSymbols(
            expr,
            compiledGraphExpressionsRef.current.get(expr.id),
            discovered
          );
        }
        return syncMathParameters(prev, Array.from(discovered), defaults).map((p) =>
          p.name in defaults ? { ...p, value: defaults[p.name] } : p
        );
      });
    }
    dirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleChangeMathParameter = (name: string, patch: Partial<MathParameterDef>) => {
    setMathParameters((prev) =>
      prev.map((p) => (p.name === name ? { ...p, ...patch } : p))
    );
    if (patch.value !== undefined) {
      lastParamSliderChangeAtRef.current = performance.now();
      if (paramSliderSettleTimerRef.current !== null) {
        window.clearTimeout(paramSliderSettleTimerRef.current);
      }
      paramSliderSettleTimerRef.current = window.setTimeout(() => {
        paramSliderSettleTimerRef.current = null;
        particleOverlayDirtyRef.current = true;
      }, 170);
    }
    dirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleAddEquationAt = (
    presetId: MatrixEquationPresetId = 'vortex',
    origin?: readonly [number, number],
    options?: CreatePlacedEquationOptions
  ) => {
    const presetMeta = MATRIX_EQUATION_PRESETS.find((p) => p.id === presetId);
    const o = origin ?? controlCenterRef.current;
    const created = createPlacedMatrixEquation(
      matrixEquationsRef.current.length,
      [o[0], o[1]],
      presetId,
      options
    );
    setMatrixEquations((prev) => {
      const next = [...prev, created];
      matrixEquationsRef.current = next;
      return next;
    });
    selectedEquationIdRef.current = created.id;
    setSelectedEquationId(created.id);
    if (presetMeta?.defaultParams) {
      const defaults = presetMeta.defaultParams;
      setMathParameters((prev) => {
        const compiled = getAlgebraBackend(created.algebra).compileMatrix3x3(created.matrix);
        const discovered = new Set<string>(compiledViewProjRef.current.symbols);
        for (const c of compiledEquationsRef.current.values()) {
          for (const s of c.symbols) discovered.add(s);
        }
        for (const expr of graphExpressionsRef.current) {
          collectGraphRowFreeSymbols(
            expr,
            compiledGraphExpressionsRef.current.get(expr.id),
            discovered
          );
        }
        for (const s of compiled.symbols) discovered.add(s);
        return syncMathParameters(prev, Array.from(discovered), defaults);
      });
    }
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const resolveGlyphDropAtClientPoint = (
    clientX: number,
    clientY: number
  ): GlyphCanvasDropResolution => {
    const container = containerRef.current;
    if (!container) return { world: null, overCanvas: false };
    const rect = container.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return { world: null, overCanvas: false };
    }
    const hitEl = document.elementFromPoint(clientX, clientY);
    const overCanvas = Boolean(hitEl && container.contains(hitEl));
    if (!overCanvas) {
      return { world: null, overCanvas: false };
    }
    const world = screenToControlProjected(
      clientX - rect.left,
      clientY - rect.top,
      Math.max(rect.width, 1),
      Math.max(rect.height, 1),
      controlCenterRef.current,
      Math.max(orthoScaleRef.current, 0.25),
      evaluatedViewProjRef.current.inv
    );
    if (!world) return { world: null, overCanvas: false };
    return {
      world: [clamp(world[0], -14, 14), clamp(world[1], -14, 14)],
      overCanvas: true,
    };
  };

  const handleCreateEquationFromGlyph = (
    glyphEntry: MathGlyphEntry,
    world: readonly [number, number] | undefined,
    presetId: MatrixEquationPresetId
  ) => {
    handleAddEquationAt(presetId, world, {
      glyph: glyphEntry.char,
    });
  };

  placeEquationAtRef.current = (wx: number, wy: number) => {
    handleAddEquationAt('vortex', [wx, wy]);
  };

  updateEquationOriginRef.current = (id: string, ox: number, oy: number) => {
    setMatrixEquations((prev) => {
      const next = prev.map((eq) =>
        eq.id === id ? { ...eq, origin: [ox, oy] as [number, number] } : eq
      );
      matrixEquationsRef.current = next;
      return next;
    });
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  updateGraphExpressionOriginRef.current = (id: string, ox: number, oy: number) => {
    setGraphExpressions((prev) => {
      const next = prev.map((expr) =>
        expr.id === id ? { ...expr, origin: [ox, oy] as [number, number] } : expr
      );
      graphExpressionsRef.current = next;
      return next;
    });
    particleOverlayDirtyRef.current = true;
  };

  const handleDuplicateEquation = (id: string) => {
    const src = matrixEquationsRef.current.find((e) => e.id === id);
    if (!src) return;
    const base = createPlacedMatrixEquation(
      matrixEquationsRef.current.length,
      [clamp(src.origin[0] + 0.85, -14, 14), clamp(src.origin[1] - 0.55, -14, 14)],
      'vortex',
      { glyph: src.glyph }
    );
    const dup: PlacedMatrixEquation = {
      ...base,
      name: `${src.name} Copy`,
      algebra: src.algebra,
      matrix: cloneMatrix3x3Exprs(src.matrix),
      layers: { ...src.layers },
      ...(src.rowLabels ? { rowLabels: [...src.rowLabels] as [string, string, string] } : {}),
      ...(src.colLabels ? { colLabels: [...src.colLabels] as [string, string, string] } : {}),
    };
    setMatrixEquations((prev) => {
      const next = [...prev, dup];
      matrixEquationsRef.current = next;
      return next;
    });
    selectedEquationIdRef.current = dup.id;
    setSelectedEquationId(dup.id);
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleUpdateEquation = (
    id: string,
    updater: (eq: PlacedMatrixEquation) => PlacedMatrixEquation
  ) => {
    setMatrixEquations((prev) => {
      const next = prev.map((eq) => (eq.id === id ? updater(eq) : eq));
      matrixEquationsRef.current = next;
      return next;
    });
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleDeleteEquation = (id: string) => {
    setMatrixEquations((prev) => {
      const next = prev.filter((eq) => eq.id !== id);
      matrixEquationsRef.current = next;
      if (selectedEquationIdRef.current === id) {
        const fallback = next[0]?.id ?? null;
        selectedEquationIdRef.current = fallback;
        setSelectedEquationId(fallback);
      }
      return next;
    });
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleApplyEquationPreset = (id: string, presetId: MatrixEquationPresetId) => {
    const presetMeta = MATRIX_EQUATION_PRESETS.find((p) => p.id === presetId);
    if (!presetMeta) return;
    setMatrixEquations((prev) => {
      const next = prev.map((eq) =>
        eq.id === id
          ? {
              ...eq,
              matrix: cloneMatrix3x3Exprs(presetMeta.matrix),
            }
          : eq
      );
      matrixEquationsRef.current = next;
      return next;
    });
    if (presetMeta.defaultParams) {
      const defaults = presetMeta.defaultParams;
      setMathParameters((prev) => {
        const compiled = getAlgebraBackend('real-homogeneous-2d').compileMatrix3x3(presetMeta.matrix);
        const discovered = new Set<string>(compiledViewProjRef.current.symbols);
        for (const c of compiledEquationsRef.current.values()) {
          for (const s of c.symbols) discovered.add(s);
        }
        for (const expr of graphExpressionsRef.current) {
          collectGraphRowFreeSymbols(
            expr,
            compiledGraphExpressionsRef.current.get(expr.id),
            discovered
          );
        }
        for (const s of compiled.symbols) discovered.add(s);
        return syncMathParameters(prev, Array.from(discovered), defaults);
      });
    }
    particleOverlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  };

  const handleAddGraphExpression = () => {
    const id = `graph-${++nextGraphExprIdRef.current}`;
    setGraphExpressions((prev) => {
      const color = EQUATION_COLOR_PALETTE[prev.length % EQUATION_COLOR_PALETTE.length];
      const next: GraphExpression[] = [
        ...prev,
        { id, source: '', visible: true, color, origin: [0, 0] },
      ];
      graphExpressionsRef.current = next;
      return next;
    });
    selectedGraphExpressionIdRef.current = id;
    setSelectedGraphExpressionId(id);
    particleOverlayDirtyRef.current = true;
  };

  const handleAddGraphPreset = (
    presetId: string,
    paramOverrides?: Readonly<Record<string, number>>
  ) => {
    const preset = findGraphExpressionPreset(presetId);
    if (!preset || preset.expressions.length === 0) return;

    let lastAddedId: string | null = null;
    setGraphExpressions((prev) => {
      const replaceSoleEmpty =
        prev.length === 1 && prev[0].source.trim() === '';
      const base = replaceSoleEmpty ? [] : prev;
      const startColorIdx = replaceSoleEmpty
        ? Math.max(0, EQUATION_COLOR_PALETTE.indexOf(prev[0].color))
        : prev.length;

      const added: GraphExpression[] = preset.expressions.map((source, idx) => {
        const nextId = `graph-${++nextGraphExprIdRef.current}`;
        lastAddedId = nextId;
        const clonedOps = cloneLeadingOps(preset.leadingOpsByRow?.[idx]);
        const tMin = preset.tMinByRow?.[idx];
        const tMax = preset.tMaxByRow?.[idx];
        const steps = preset.stepsByRow?.[idx];
        return {
          id: nextId,
          source,
          visible: true,
          color:
            EQUATION_COLOR_PALETTE[
              (startColorIdx + idx) % EQUATION_COLOR_PALETTE.length
            ],
          origin: [0, 0] as [number, number],
          ...(tMin !== undefined ? { tMin } : {}),
          ...(tMax !== undefined ? { tMax } : {}),
          ...(steps !== undefined ? { steps } : {}),
          ...(clonedOps !== undefined ? { leadingOps: clonedOps } : {}),
        };
      });

      const next: GraphExpression[] = [...base, ...added];
      graphExpressionsRef.current = next;
      return next;
    });
    if (lastAddedId) {
      selectedGraphExpressionIdRef.current = lastAddedId;
      setSelectedGraphExpressionId(lastAddedId);
    }

    const enablePleccative =
      preset.pleccativeView === true || preset.category === 'pleccative';
    if (enablePleccative && !pleccativeViewRef.current.enabled) {
      const nextPv: PleccativeViewConfig = {
        ...pleccativeViewRef.current,
        enabled: true,
      };
      pleccativeViewRef.current = nextPv;
      setPleccativeView(nextPv);
    }

    const effectiveParams = paramOverrides ?? preset.defaultParams;
    if (effectiveParams && Object.keys(effectiveParams).length > 0) {
      const presetRows = preset.expressions.map((source, idx) => ({
        id: `preset-${idx}`,
        source,
        visible: true,
        tMin: preset.tMinByRow?.[idx],
        tMax: preset.tMaxByRow?.[idx],
        leadingOps: cloneLeadingOps(preset.leadingOpsByRow?.[idx]),
      }));
      const presetCompiled = compileGraphList(presetRows, {
        pleccativeView: enablePleccative || pleccativeViewRef.current.enabled,
      });
      setMathParameters((prev) => {
        const discovered = new Set<string>(compiledViewProjRef.current.symbols);
        for (const c of compiledEquationsRef.current.values()) {
          for (const s of c.symbols) discovered.add(s);
        }
        for (const expr of graphExpressionsRef.current) {
          collectGraphRowFreeSymbols(
            expr,
            compiledGraphExpressionsRef.current.get(expr.id),
            discovered
          );
        }
        for (const row of presetRows) {
          collectGraphRowFreeSymbols(row, presetCompiled.get(row.id), discovered);
        }
        for (const key of Object.keys(effectiveParams)) {
          discovered.add(key);
        }
        return syncMathParameters(prev, Array.from(discovered), effectiveParams);
      });
    }

    particleOverlayDirtyRef.current = true;
  };

  const handleUpdateGraphExpression = (id: string, patch: Partial<GraphExpression>) => {
    setGraphExpressions((prev) => {
      const next = prev.map((expr) => (expr.id === id ? { ...expr, ...patch } : expr));
      graphExpressionsRef.current = next;
      return next;
    });
    particleOverlayDirtyRef.current = true;
  };

  const handleDuplicateGraphExpression = (id: string) => {
    let createdId: string | null = null;
    setGraphExpressions((prev) => {
      const source = prev.find((expr) => expr.id === id);
      if (!source) return prev;
      const nextId = `graph-${++nextGraphExprIdRef.current}`;
      createdId = nextId;
      const color = EQUATION_COLOR_PALETTE[prev.length % EQUATION_COLOR_PALETTE.length];
      const ox = source.origin?.[0] ?? 0;
      const oy = source.origin?.[1] ?? 0;
      const clonedOps = cloneLeadingOps(source.leadingOps);
      const copy: GraphExpression = {
        ...source,
        id: nextId,
        color,
        origin: [Math.min(14, Math.max(-14, ox + 0.5)), oy],
        ...(clonedOps !== undefined ? { leadingOps: clonedOps } : { leadingOps: undefined }),
      };
      const next = [...prev, copy];
      graphExpressionsRef.current = next;
      return next;
    });
    if (createdId) {
      selectedGraphExpressionIdRef.current = createdId;
      setSelectedGraphExpressionId(createdId);
    }
    particleOverlayDirtyRef.current = true;
  };

  const handleDeleteGraphExpression = (id: string) => {
    setGraphExpressions((prev) => {
      const next = prev.filter((expr) => expr.id !== id);
      graphExpressionsRef.current = next;
      if (selectedGraphExpressionIdRef.current === id) {
        const fallback = next[0]?.id ?? null;
        selectedGraphExpressionIdRef.current = fallback;
        setSelectedGraphExpressionId(fallback);
      }
      return next;
    });
    particleOverlayDirtyRef.current = true;
  };

  const handleChangeCatastropheGraph = (nextGraph: MultiverseGraph) => {
    stopCatastropheSolver(false);
    catastropheGraphRef.current = nextGraph;
    setCatastrophePreset('custom');
    setCatastropheGraph(nextGraph);
    dirtyRef.current = true;
  };

  const handleClearPaintedField = () => {
    stopCatastropheSolver(false);
    clearTargetVectorGrid(targetGridRef.current);
    targetGridVersionRef.current += 1;
    setPaintedCellCount(0);
    setExcludedPaintedCellCount(0);
    setSolverFitError(null);
    setSolverEvaluations(0);
    particleOverlayDirtyRef.current = true;
  };

  const handleToggleSolveField = () => {
    if (isSolvingRef.current) {
      stopCatastropheSolver(true);
      return;
    }

    const samples = extractSparseTargets(targetGridRef.current);
    if (samples.length === 0) return;

    solverSettlingRef.current = false;
    solverSettleRemainingRef.current = 0;

    let startGraph = catastropheGraphRef.current;
    if (solverSeedMode === 'auto-seed' || startGraph.wormholes.length === 0) {
      startGraph = createAutoSeededGraph(startGraph, samples);
      catastropheGraphRef.current = startGraph;
      setCatastropheGraph(startGraph);
      setSelectedGeneratorId(startGraph.wormholes[0]?.id ?? null);
      dirtyRef.current = true;
    }

    const solver = new InverseSdfSolver(startGraph, samples);
    solverRef.current = solver;
    solverBestGraphRef.current = solver.getBestGraph();
    solverElapsedSecRef.current = 0;
    isSolvingRef.current = true;
    setCatastrophePreset('custom');
    setIsSolving(true);
    setSolverFitError(solver.getBestError());
    setSolverEvaluations(0);
  };

  const handleResetControlView = () => {
    setOrthoScale(4.0);
    setControlCenter([0, 0]);
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleSpawnWavefront = () => {
    const container = containerRef.current;
    const aspect = container
      ? (container.clientWidth || 1280) / Math.max(container.clientHeight || 720, 1)
      : 16 / 9;
    const burst = spawnWavefrontBurst(
      orthoScaleRef.current,
      controlCenterRef.current,
      aspect,
      particleBurstIndexRef.current++,
      24
    );
    const list = particlesRef.current;
    list.push(...burst);
    if (list.length > MAX_CATASTROPHE_PARTICLES) {
      list.splice(0, list.length - MAX_CATASTROPHE_PARTICLES);
    }
    if (!particlesRunningRef.current) {
      particlesRunningRef.current = true;
      setParticlesRunning(true);
    }
    setParticleCount(list.length);
    particleOverlayDirtyRef.current = true;
  };

  const handleClearParticles = () => {
    particlesRef.current = [];
    particleBurstIndexRef.current = 0;
    setParticleCount(0);
    setCatastropheReadout((prev) => (prev?.source === 'particle' ? null : prev));
    particleOverlayDirtyRef.current = true;
  };

  const [explorerJsonSaved, setExplorerJsonSaved] = useState(false);
  const [jsonEditorTarget, setJsonEditorTarget] = useState<'explorer' | 'catastrophe' | null>(
    null
  );
  const [vectorExportTarget, setVectorExportTarget] = useState<'explorer' | 'catastrophe' | null>(
    null
  );
  const [shapeBrowserOpen, setShapeBrowserOpen] = useState(false);

  const initialCatastropheVectorLayers = useMemo<CatastropheVectorLayerFlags>(
    () => ({
      phaseRegimes: catastropheLayers.phaseRegimes,
      cartesianGrid: catastropheLayers.cartesianGrid,
      bifurcationFolds: catastropheLayers.bifurcationFolds,
      displacementVectors: catastropheLayers.displacementVectors,
      forceVectors: catastropheLayers.forceVectors,
      metricRings: metricState.showDistanceRings,
      calcBoundary: catastropheLayers.calcBoundary,
      generatorOutlines: true,
      paintedField: paintedCellCount > 0,
      particles: particleCount > 0,
      matrixEquations: matrixEquations.length > 0,
      axisRulers: true,
    }),
    [
      catastropheLayers,
      metricState.showDistanceRings,
      paintedCellCount,
      particleCount,
      matrixEquations.length,
    ]
  );

  const initialExplorerVectorLayers = useMemo<ExplorerVectorLayerFlags>(
    () => ({
      diagnosticRegions: diagnosticMode !== 0,
      skyGrid: true,
      throatSilhouettes: true,
      wireframeCages: showOverlay3d,
      animationPath: keyframes.length >= 2,
      selfReflection: showSelfMarker,
    }),
    [diagnosticMode, showOverlay3d, showSelfMarker, keyframes.length]
  );

  useEffect(() => {
    if (!explorerJsonSaved) return;
    const timer = window.setTimeout(() => setExplorerJsonSaved(false), 1500);
    return () => window.clearTimeout(timer);
  }, [explorerJsonSaved]);

  const buildCatastropheSceneJson = (): string =>
    serializeCatastropheLabScene({
      theme: {
        paletteId: activeTheme.id,
        paletteName: activeTheme.name,
        isDark: activeTheme.isDark,
      },
      activePreset: catastrophePreset,
      graph: catastropheGraphRef.current,
      selectedGeneratorId: selectedGeneratorIdRef.current,
      controlCenter: controlCenterRef.current,
      orthoScale: orthoScaleRef.current,
      gridDensity: controlGridDensityRef.current,
      axisDomains: axisDomainsRef.current,
      layers: catastropheLayersRef.current,
      arrowheadStyles: arrowheadStylesRef.current,
      interactionMode: catastropheInteractionModeRef.current,
      metricState: metricStateRef.current,
      isometricEnabled: catastropheIsoRef.current,
      isoLayerVisible: isoLayerVisibleRef.current,
      brush: {
        radius: brushRadiusRef.current,
        strength: brushStrengthRef.current,
        falloff: brushFalloffRef.current,
      },
      solver: {
        seedMode: solverSeedMode,
        pace: solverPaceRef.current,
        isSolving: isSolvingRef.current,
        fitError: solverFitError,
        evaluations: solverEvaluations,
      },
      targetGrid: targetGridRef.current,
      particles: {
        running: particlesRunningRef.current,
        speed: particleSpeedRef.current,
        damping: particleDampingRef.current,
        items: particlesRef.current,
      },
      telemetry: {
        hudOpen: mathHudOpenRef.current,
        stickyCursor: mathCursorStickyRef.current,
        cursorSimCoords: telemetryWorldRef.current,
        sample: mathTelemetry,
      },
      viewProjection: viewProjectionRef.current,
      mathParameters: mathParametersRef.current,
      matrixEquations: matrixEquationsRef.current,
      selectedEquationId: selectedEquationIdRef.current,
      particleForceSource: particleForceSourceRef.current,
    });

  const applyCatastropheSceneJson = (jsonText: string) => {
    const parsed = parseCatastropheLabSceneJson(jsonText);
    stopCatastropheSolver(false);

    if (parsed.themePaletteId) {
      const nextTheme = getPaletteTheme(parsed.themePaletteId);
      setActivePaletteId(nextTheme.id);
    }

    catastropheGraphRef.current = parsed.graph;
    setCatastropheGraph(parsed.graph);
    setCatastrophePreset(parsed.activePreset);
    selectedGeneratorIdRef.current = parsed.selectedGeneratorId;
    setSelectedGeneratorId(parsed.selectedGeneratorId);

    controlCenterRef.current = parsed.controlCenter;
    setControlCenter(parsed.controlCenter);
    orthoScaleRef.current = parsed.orthoScale;
    setOrthoScale(parsed.orthoScale);
    controlGridDensityRef.current = parsed.gridDensity;
    setControlGridDensity(parsed.gridDensity);
    axisDomainsRef.current = parsed.axisDomains;
    setAxisDomains(parsed.axisDomains);

    catastropheLayersRef.current = parsed.layers;
    setCatastropheLayers(parsed.layers);
    arrowheadStylesRef.current = parsed.arrowheadStyles;
    setArrowheadStyles(parsed.arrowheadStyles);
    catastropheInteractionModeRef.current = parsed.interactionMode;
    setCatastropheInteractionMode(parsed.interactionMode);

    metricStateRef.current = parsed.metricState;
    setMetricState(parsed.metricState);
    catastropheIsoRef.current = parsed.isometricEnabled;
    setCatastropheIso(parsed.isometricEnabled);
    isoLayerVisibleRef.current = parsed.isoLayerVisible;
    setIsoLayerVisible(parsed.isoLayerVisible);

    brushRadiusRef.current = parsed.brush.radius;
    setBrushRadius(parsed.brush.radius);
    brushStrengthRef.current = parsed.brush.strength;
    setBrushStrength(parsed.brush.strength);
    brushFalloffRef.current = parsed.brush.falloff;
    setBrushFalloff(parsed.brush.falloff);

    setSolverSeedMode(parsed.solver.seedMode);
    solverPaceRef.current = parsed.solver.pace;
    setSolverPace(parsed.solver.pace);
    setSolverFitError(null);
    setSolverEvaluations(0);

    targetGridRef.current = parsed.targetGrid;
    targetGridVersionRef.current += 1;
    setPaintedCellCount(countPaintedCells(parsed.targetGrid));
    setExcludedPaintedCellCount(countExcludedPaintedCells(parsed.targetGrid));

    particlesRunningRef.current = parsed.particles.running;
    setParticlesRunning(parsed.particles.running);
    particleSpeedRef.current = parsed.particles.speed;
    setParticleSpeed(parsed.particles.speed);
    particleDampingRef.current = parsed.particles.damping;
    setParticleDamping(parsed.particles.damping);
    particlesRef.current = parsed.particles.items;
    particleBurstIndexRef.current = parsed.particles.items.length;
    setParticleCount(parsed.particles.items.length);

    mathHudOpenRef.current = parsed.telemetry.hudOpen;
    setMathHudOpen(parsed.telemetry.hudOpen);
    mathCursorStickyRef.current = parsed.telemetry.stickyCursor;
    setMathCursorSticky(parsed.telemetry.stickyCursor);
    telemetryWorldRef.current = parsed.telemetry.cursorSimCoords;

    viewProjectionRef.current = parsed.viewProjection;
    setViewProjection(parsed.viewProjection);
    mathParametersRef.current = parsed.mathParameters;
    mathParamValuesRef.current = parameterValuesMap(parsed.mathParameters);
    setMathParameters(parsed.mathParameters);
    matrixEquationsRef.current = parsed.matrixEquations;
    setMatrixEquations(parsed.matrixEquations);
    selectedEquationIdRef.current = parsed.selectedEquationId;
    setSelectedEquationId(parsed.selectedEquationId);
    particleForceSourceRef.current = parsed.particleForceSource;
    setParticleForceSource(parsed.particleForceSource);

    setCatastropheProbe(null);
    setCatastropheReadout(null);
    telemetryDirtyRef.current = true;
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
  };

  const handleDownloadCatastropheJson = () => {
    const json = buildCatastropheSceneJson();
    const modeSlug = metricStateRef.current.solverMode === 'metric' ? 'metric' : 'sdf';
    triggerJsonFileDownload(json, `catastrophe-lab-${modeSlug}-scene`);
  };

  const handleUploadCatastropheJson = async (file: File) => {
    const text = await file.text();
    applyCatastropheSceneJson(text);
  };

  const handleCopyCatastropheJson = async () => {
    await copyJsonToClipboard(buildCatastropheSceneJson());
  };

  const handlePasteCatastropheJson = async () => {
    const text = await readJsonFromClipboard();
    applyCatastropheSceneJson(text);
  };

  const buildExplorerSceneJson = (): string => {
    const livePose = captureKeyframeRef.current();
    const skyFileLabels: Record<string, string | null> = {};
    for (const [id, meta] of Object.entries(skyMetaById)) {
      skyFileLabels[id] = meta.fileLabel;
    }
    return serializeWormholeExplorerScene({
      theme: {
        paletteId: activeTheme.id,
        paletteName: activeTheme.name,
        isDark: activeTheme.isDark,
      },
      activePreset,
      graph: graphRef.current,
      activeUniverseIndex: safeRoomIndex,
      camera: livePose
        ? {
            position: livePose.position,
            quaternion: livePose.quaternion,
            target: livePose.target,
            clearance,
          }
        : {
            position: [hud.x, hud.y, hud.z],
            quaternion: [0, 0, 0, 1],
            target: [0, 0, 3],
            clearance,
          },
      rendering: {
        maxSteps,
        maxCrossings,
        diagnosticMode,
        quality,
        showOverlay3d,
        showSelfMarker,
      },
      skyFileLabelsByUniverseId: skyFileLabels,
      overlaps,
      keyframes,
      animation: {
        interpolation: interpMode,
        durationSec,
        loop: loopAnim,
        format: movieFormat,
      },
      telemetry: {
        hudOpen: mathHudOpenRef.current,
        stickyCursor: mathCursorStickyRef.current,
        sample: mathTelemetry,
      },
    });
  };

  const applyExplorerSceneJson = (jsonText: string) => {
    const parsed = parseWormholeExplorerSceneJson(jsonText);
    isPlayingAnimRef.current = false;
    setIsPlayingAnim(false);
    clearAllSkiesRef.current();

    if (parsed.themePaletteId) {
      const nextTheme = getPaletteTheme(parsed.themePaletteId);
      setActivePaletteId(nextTheme.id);
    }

    graphRef.current = parsed.graph;
    setGraph(parsed.graph);
    setKeyframes(parsed.keyframes);
    animProgressRef.current = 0;
    setAnimProgress(0);
    setRenderNotice(null);
    setActivePreset(parsed.activePreset);
    setWorkspaceSelection(
      parsed.graph.universes[0] ? { type: 'universe', id: parsed.graph.universes[0].id } : null
    );

    if (parsed.rendering) {
      if (parsed.rendering.maxSteps !== undefined) setMaxSteps(parsed.rendering.maxSteps);
      if (parsed.rendering.maxCrossings !== undefined) {
        setMaxCrossings(parsed.rendering.maxCrossings);
      }
      if (parsed.rendering.diagnosticMode !== undefined) {
        setDiagnosticMode(parsed.rendering.diagnosticMode);
      }
      if (parsed.rendering.quality !== undefined) setQuality(parsed.rendering.quality);
      if (parsed.rendering.showOverlay3d !== undefined) {
        setShowOverlay3d(parsed.rendering.showOverlay3d);
      }
      if (parsed.rendering.showSelfMarker !== undefined) {
        setShowSelfMarker(parsed.rendering.showSelfMarker);
      }
    }

    if (parsed.animation) {
      if (parsed.animation.interpolation !== undefined) {
        setInterpMode(parsed.animation.interpolation);
      }
      if (parsed.animation.durationSec !== undefined) {
        setDurationSec(parsed.animation.durationSec);
      }
      if (parsed.animation.loop !== undefined) setLoopAnim(parsed.animation.loop);
      if (parsed.animation.format !== undefined) setMovieFormat(parsed.animation.format);
    }

    if (parsed.telemetry) {
      if (parsed.telemetry.hudOpen !== undefined) {
        mathHudOpenRef.current = parsed.telemetry.hudOpen;
        setMathHudOpen(parsed.telemetry.hudOpen);
      }
      if (parsed.telemetry.stickyCursor !== undefined) {
        mathCursorStickyRef.current = parsed.telemetry.stickyCursor;
        setMathCursorSticky(parsed.telemetry.stickyCursor);
      }
    }

    const nextRoom = parsed.observer?.activeUniverseIndex ?? 0;
    roomRef.current = nextRoom;
    setRoom(nextRoom);
    overlayDirtyRef.current = true;
    telemetryDirtyRef.current = true;
    dirtyRef.current = true;

    if (parsed.observer?.camera) {
      applyKeyframeRef.current({
        room: nextRoom,
        universeId: parsed.graph.universes[nextRoom]?.id,
        position: parsed.observer.camera.position,
        quaternion: parsed.observer.camera.quaternion,
        target: parsed.observer.camera.target,
      });
    } else if (parsed.keyframes.length > 0) {
      applyKeyframeRef.current(parsed.keyframes[0]);
    } else {
      frameRef.current();
    }
  };

  const handleDownloadExplorerJson = () => {
    const json = buildExplorerSceneJson();
    triggerJsonFileDownload(json, 'wormhole-explorer-scene');
    setExplorerJsonSaved(true);
  };

  const handleUploadExplorerJson = async (file: File) => {
    const text = await file.text();
    applyExplorerSceneJson(text);
  };

  const handleCopyExplorerJson = async () => {
    await copyJsonToClipboard(buildExplorerSceneJson());
  };

  const handlePasteExplorerJson = async () => {
    const text = await readJsonFromClipboard();
    applyExplorerSceneJson(text);
  };

  const handleSwapObserverUniverse = () => {
    if (graph.universes.length <= 1) return;
    const next = (safeRoomIndex + 1) % graph.universes.length;
    roomRef.current = next;
    setRoom(next);
    overlayDirtyRef.current = true;
  };

  const explorerDockTools: DockTool[] = [
    {
      id: 'navigate',
      label: 'Navigate',
      icon: <Compass className="h-4 w-4" />,
      indicatorActive: virtualSticksEnabled,
      content: (
        <NavigateDockPanel
          activeUniverseName={activeUniverse?.name ?? 'Universe A'}
          universeCount={graph.universes.length}
          wormholeCount={graph.wormholes.length}
          onEnterThroat={() => enterThroatRef.current()}
          onSwapUniverse={handleSwapObserverUniverse}
          onCenterLevel={() => centerDirectRef.current()}
          onFrameThroat={() => frameRef.current()}
          onResetCamera={handleResetCamera}
          virtualSticksEnabled={virtualSticksEnabled}
          onToggleVirtualSticks={() => setVirtualSticksEnabled((prev) => !prev)}
        />
      ),
    },
    {
      id: 'throat',
      label: 'Throat',
      icon: <Orbit className="h-4 w-4" />,
      content: (
        <ThroatDockPanel
          graph={graph}
          selection={workspaceSelection}
          onSelect={setWorkspaceSelection}
          onUpdateWormhole={updateWormholeById}
        />
      ),
    },
    {
      id: 'shapes',
      label: 'Shapes',
      icon: <LayoutGrid className="h-4 w-4" />,
      indicatorActive: shapeBrowserOpen,
      customSurface: true,
    },
    {
      id: 'sky',
      label: 'Sky',
      icon: <Sun className="h-4 w-4" />,
      content: (
        <SkyDockPanel
          graph={graph}
          activeUniverseIndex={safeRoomIndex}
          selection={workspaceSelection}
          onSelect={setWorkspaceSelection}
          skyMetaById={skyMetaById}
          onUpdateUniverse={updateUniverseField}
          onUploadUniverseSky={(id, file) => uploadUniverseSkyRef.current(id, file)}
          onClearUniverseSky={(id) => clearUniverseSkyRef.current(id)}
          onPreviewGridLine={handlePreviewGridLine}
          activeTheme={activeTheme}
        />
      ),
    },
    {
      id: 'multiverse',
      label: 'Multiverse',
      icon: <GitBranch className="h-4 w-4" />,
      badge: overlaps.length > 0 ? overlaps.length : undefined,
      indicatorActive: showOverlay3d || workspaceOpen,
      content: (
        <MultiverseDockPanel
          graph={graph}
          activePreset={activePreset}
          onSelectPreset={handleSelectPreset}
          onAddUniverse={handleQuickAddUniverse}
          onAddWormhole={handleQuickAddWormhole}
          showOverlay3d={showOverlay3d}
          onToggleOverlay3d={() => setShowOverlay3d((prev) => !prev)}
          showSelfMarker={showSelfMarker}
          onToggleSelfMarker={() => setShowSelfMarker((prev) => !prev)}
          overlaps={overlaps}
          onFixFirstOverlap={() => {
            if (overlaps.length === 0) return;
            setWorkspaceOpen(true);
            setWorkspaceSelection({
              type: 'mouth',
              id: overlaps[0].wormholeAId,
              end: overlaps[0].endA,
            });
          }}
          architectOpen={workspaceOpen}
          onToggleArchitect={() => setWorkspaceOpen((prev) => !prev)}
          onDownloadSceneJson={handleDownloadExplorerJson}
          onUploadSceneJson={handleUploadExplorerJson}
          onCopySceneJson={handleCopyExplorerJson}
          onPasteSceneJson={handlePasteExplorerJson}
          onOpenJsonEditor={() => {
            setActivePopover(null);
            setJsonEditorTarget('explorer');
          }}
          onOpenVectorExport={() => {
            setActivePopover(null);
            setVectorExportTarget('explorer');
          }}
          jsonSaved={explorerJsonSaved}
        />
      ),
    },
    {
      id: 'animate',
      label: 'Animate',
      icon: <Clapperboard className="h-4 w-4" />,
      badge: keyframes.length > 0 ? keyframes.length : undefined,
      indicatorActive: isPlayingAnim,
      customSurface: true,
    },
    {
      id: 'render',
      label: 'Render',
      icon: <SlidersHorizontal className="h-4 w-4" />,
      indicatorActive: diagnosticMode !== 0,
      content: (
        <RenderDockPanel
          diagnosticMode={diagnosticMode}
          onChangeDiagnosticMode={setDiagnosticMode}
          mathHudOpen={mathHudOpen}
          onToggleMathHud={() => setMathHudOpen((prev) => !prev)}
          wormholeCount={graph.wormholes.length}
          avgGravity={avgGravity}
          onChangeAllGravity={(value) => {
            setGraph((prev) => ({
              ...prev,
              wormholes: prev.wormholes.map((wh) => ({ ...wh, gravityRatio: value })),
            }));
          }}
          maxSteps={maxSteps}
          onChangeMaxSteps={setMaxSteps}
          maxCrossings={maxCrossings}
          onChangeMaxCrossings={setMaxCrossings}
          quality={quality}
          minQuality={MIN_QUALITY}
          onChangeQuality={(value) => {
            perfMonitorRef.current.setManualOverride(value > MIN_QUALITY);
            setQuality(value);
          }}
          onResetAll={resetAll}
        />
      ),
    },
    {
      id: 'particles',
      label: 'Particles',
      icon: <CircleDot className="h-4 w-4" />,
      badge: explorerParticleCount > 0 ? explorerParticleCount : undefined,
      indicatorActive:
        explorerPlaceParticles || (explorerParticlesRunning && explorerParticleCount > 0),
      content: (
        <ParticlesDockPanel
          particleCount={explorerParticleCount}
          maxParticles={MAX_EXPLORER_PARTICLES}
          wormholeCount={graph.wormholes.length}
          running={explorerParticlesRunning}
          onToggleRunning={() => setExplorerParticlesRunning((prev) => !prev)}
          showTrails={explorerShowTrails}
          onToggleTrails={() => setExplorerShowTrails((prev) => !prev)}
          placeOnClick={explorerPlaceParticles}
          onTogglePlaceOnClick={() => setExplorerPlaceParticles((prev) => !prev)}
          aimMode={explorerParticleAimMode}
          onChangeAimMode={setExplorerParticleAimMode}
          throwSpeed={explorerThrowSpeed}
          onChangeThrowSpeed={setExplorerThrowSpeed}
          ballRadius={explorerBallRadius}
          onChangeBallRadius={setExplorerBallRadius}
          simSpeed={explorerSimSpeed}
          onChangeSimSpeed={setExplorerSimSpeed}
          damping={explorerParticleDamping}
          onChangeDamping={setExplorerParticleDamping}
          onThrowSingle={() => throwSingleParticleRef.current()}
          onThrowVolley={() => throwVolleyParticlesRef.current()}
          onClearAll={() => clearExplorerParticlesRef.current()}
        />
      ),
    },
  ];

  const catastropheDockTools: DockTool[] = [
    {
      id: 'iso-layers',
      label: 'Layers',
      icon: <Layers className="h-4 w-4" />,
      indicatorActive: catastropheIso,
      badge: catastropheIso ? isoLayerVisible.filter(Boolean).length : undefined,
      content: (
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            aria-pressed={catastropheIso}
            onClick={() => {
              catastropheIsoRef.current = !catastropheIsoRef.current;
              setCatastropheIso(catastropheIsoRef.current);
              dirtyRef.current = true;
            }}
            className={`flex min-h-[38px] items-center justify-between rounded border px-3 py-1.5 text-xs font-semibold transition ${
              catastropheIso
                ? 'border-cyan-400/85 bg-cyan-950/85 text-cyan-100'
                : 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-500'
            }`}
          >
            <span>Isometric Exploded Layers</span>
            <span className="font-mono text-[10px]">{catastropheIso ? 'On' : 'Off'}</span>
          </button>

          {catastropheIso && (
            <>
              {/* Isometric Camera Controls: Zoom, Yaw Orbit, Pitch Tilt & Presets */}
              <div className="flex flex-col gap-2 rounded border border-slate-800/90 bg-slate-950/60 px-2.5 py-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="font-medium text-slate-200">Isometric Camera</span>
                  <button
                    type="button"
                    title="Reset isometric rotation and zoom to classic default"
                    onClick={() => {
                      isoYawDegRef.current = ISO_DEFAULT_YAW_DEG;
                      isoPitchDegRef.current = ISO_DEFAULT_PITCH_DEG;
                      isoZoomRef.current = ISO_DEFAULT_ZOOM;
                      setIsoYawDeg(ISO_DEFAULT_YAW_DEG);
                      setIsoPitchDeg(ISO_DEFAULT_PITCH_DEG);
                      setIsoZoom(ISO_DEFAULT_ZOOM);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="font-mono text-[10px] text-cyan-300 transition hover:text-cyan-200"
                  >
                    Reset
                  </button>
                </div>

                {/* Zoom */}
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <label htmlFor="iso-zoom-slider" className="text-slate-400">
                      Zoom
                    </label>
                    <button
                      type="button"
                      title="Reset zoom to 1.00x"
                      onClick={() => {
                        isoZoomRef.current = ISO_DEFAULT_ZOOM;
                        setIsoZoom(ISO_DEFAULT_ZOOM);
                        isoCompositeDirtyRef.current = true;
                        particleOverlayDirtyRef.current = true;
                      }}
                      className="font-mono text-cyan-300 tabular-nums hover:text-cyan-200"
                    >
                      {isoZoom.toFixed(2)}x
                    </button>
                  </div>
                  <input
                    id="iso-zoom-slider"
                    type="range"
                    min={ISO_MIN_ZOOM}
                    max={ISO_MAX_ZOOM}
                    step={0.05}
                    value={isoZoom}
                    onChange={(e) => {
                      const next = clampIsoZoom(parseFloat(e.target.value));
                      isoZoomRef.current = next;
                      setIsoZoom(next);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="h-1.5 w-full accent-cyan-400"
                  />
                </div>

                {/* Yaw Rotation */}
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <label htmlFor="iso-yaw-slider" className="text-slate-400">
                      Rotate (Yaw)
                    </label>
                    <button
                      type="button"
                      title="Reset yaw to 45°"
                      onClick={() => {
                        isoYawDegRef.current = ISO_DEFAULT_YAW_DEG;
                        setIsoYawDeg(ISO_DEFAULT_YAW_DEG);
                        isoCompositeDirtyRef.current = true;
                        particleOverlayDirtyRef.current = true;
                      }}
                      className="font-mono text-cyan-300 tabular-nums hover:text-cyan-200"
                    >
                      {Math.round(isoYawDeg)}°
                    </button>
                  </div>
                  <input
                    id="iso-yaw-slider"
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={isoYawDeg}
                    onChange={(e) => {
                      const next = normalizeIsoYawDeg(parseFloat(e.target.value));
                      isoYawDegRef.current = next;
                      setIsoYawDeg(next);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="h-1.5 w-full accent-cyan-400"
                  />
                </div>

                {/* Pitch Tilt */}
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <label htmlFor="iso-pitch-slider" className="text-slate-400">
                      Tilt (Pitch)
                    </label>
                    <button
                      type="button"
                      title="Reset pitch to 35° isometric elevation"
                      onClick={() => {
                        isoPitchDegRef.current = ISO_DEFAULT_PITCH_DEG;
                        setIsoPitchDeg(ISO_DEFAULT_PITCH_DEG);
                        isoCompositeDirtyRef.current = true;
                        particleOverlayDirtyRef.current = true;
                      }}
                      className="font-mono text-cyan-300 tabular-nums hover:text-cyan-200"
                    >
                      {Math.round(isoPitchDeg)}°
                    </button>
                  </div>
                  <input
                    id="iso-pitch-slider"
                    type="range"
                    min={ISO_MIN_PITCH_DEG}
                    max={ISO_MAX_PITCH_DEG}
                    step={1}
                    value={isoPitchDeg}
                    onChange={(e) => {
                      const next = clampIsoPitchDeg(parseFloat(e.target.value));
                      isoPitchDegRef.current = next;
                      setIsoPitchDeg(next);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="h-1.5 w-full accent-cyan-400"
                  />
                </div>

                {/* Quick Camera Presets */}
                <div className="grid grid-cols-4 gap-1 pt-0.5 font-mono text-[9.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      isoYawDegRef.current = ISO_DEFAULT_YAW_DEG;
                      isoPitchDegRef.current = ISO_DEFAULT_PITCH_DEG;
                      setIsoYawDeg(ISO_DEFAULT_YAW_DEG);
                      setIsoPitchDeg(ISO_DEFAULT_PITCH_DEG);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 py-1 text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                  >
                    Iso
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      isoPitchDegRef.current = 14;
                      setIsoPitchDeg(14);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 py-1 text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                  >
                    Side
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      isoPitchDegRef.current = 78;
                      setIsoPitchDeg(78);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 py-1 text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                  >
                    Top
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = normalizeIsoYawDeg(isoYawDegRef.current + 90);
                      isoYawDegRef.current = next;
                      setIsoYawDeg(next);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 py-1 text-slate-300 transition hover:border-cyan-400/60 hover:text-cyan-200"
                  >
                    +90°
                  </button>
                </div>
              </div>

              {/* Feature 3: Explode Spread Slider (0.0x → 2.0x) */}
              <div className="flex flex-col gap-1 rounded border border-slate-800/90 bg-slate-950/60 px-2.5 py-2">
                <div className="flex items-center justify-between text-[10.5px]">
                  <label htmlFor="iso-spread-slider" className="font-medium text-slate-300">
                    Explode Spread
                  </label>
                  <button
                    type="button"
                    title="Reset spread to 1.0x"
                    onClick={() => {
                      isoSpreadRef.current = 1.0;
                      setIsoSpread(1.0);
                      isoCompositeDirtyRef.current = true;
                      particleOverlayDirtyRef.current = true;
                    }}
                    className="font-mono text-[10px] text-cyan-300 tabular-nums hover:text-cyan-200"
                  >
                    {isoSpread.toFixed(2)}x
                  </button>
                </div>
                <input
                  id="iso-spread-slider"
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={isoSpread}
                  onChange={(e) => {
                    const next = parseFloat(e.target.value);
                    isoSpreadRef.current = next;
                    setIsoSpread(next);
                    isoCompositeDirtyRef.current = true;
                    particleOverlayDirtyRef.current = true;
                  }}
                  className="h-1.5 w-full accent-cyan-400"
                />
                <div className="flex justify-between font-mono text-[9px] text-slate-500">
                  <span>0.0x Flat</span>
                  <span>1.0x</span>
                  <span>2.0x Wide</span>
                </div>
              </div>

              {/* Features 4 & 5: Paired Vector Layers, Riemann Sheet Fold, 3D SDF Wireframe */}
              <div className="grid grid-cols-1 gap-1">
                <button
                  type="button"
                  aria-pressed={isoPairVectors}
                  onClick={() => {
                    const next = !isoPairVectorsRef.current;
                    isoPairVectorsRef.current = next;
                    setIsoPairVectors(next);
                  }}
                  title="Collapse Flat vectors onto Flat sheet and Turned vectors onto Upside-down sheet (7 → 5 planes)"
                  className={`flex min-h-[30px] items-center justify-between rounded border px-2.5 py-1 text-[10.5px] transition ${
                    isoPairVectors
                      ? 'border-cyan-500/60 bg-cyan-950/60 text-cyan-100'
                      : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>Pair Vectors to Sheets</span>
                  <span className="font-mono text-[9.5px] text-slate-400">
                    {isoPairVectors ? '5 planes' : '7 planes'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={isoRiemannFold}
                  onClick={() => {
                    const next = !isoRiemannFoldRef.current;
                    isoRiemannFoldRef.current = next;
                    setIsoRiemannFold(next);
                  }}
                  title="Smoothly curve Flat & Upside-down sheets by sign(det J)·tanh(|det J|) so they join physically along the Crease"
                  className={`flex min-h-[30px] items-center justify-between rounded border px-2.5 py-1 text-[10.5px] transition ${
                    isoRiemannFold
                      ? 'border-amber-400/70 bg-amber-950/60 text-amber-100'
                      : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>Riemann Sheet Fold</span>
                  <span className="font-mono text-[9.5px] text-slate-400">
                    {isoRiemannFold ? 'Folded' : 'Flat'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={isoShowSdfWireframe}
                  onClick={() => {
                    const next = !isoShowSdfWireframeRef.current;
                    isoShowSdfWireframeRef.current = next;
                    setIsoShowSdfWireframe(next);
                  }}
                  title="Show translucent 3D physical SDF ghost scaled to exact Throat Radius on Layer 4 (Door rim)"
                  className={`flex min-h-[30px] items-center justify-between rounded border px-2.5 py-1 text-[10.5px] transition ${
                    isoShowSdfWireframe
                      ? 'border-rose-400/60 bg-rose-950/50 text-rose-100'
                      : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span>3D SDF Wireframe</span>
                  <span className="font-mono text-[9.5px] text-slate-400">
                    {isoShowSdfWireframe ? 'On' : 'Off'}
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="font-mono text-cyan-200 tabular-nums">
                  {isoLayerVisible.filter(Boolean).length} / {ISO_LAYERS.length} planes visible
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isoLayerVisible.every(Boolean)}
                    onClick={() => {
                      const next = ISO_LAYERS.map(() => true);
                      isoLayerVisibleRef.current = next;
                      setIsoLayerVisible(next);
                      isoCompositeDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200 transition hover:border-cyan-400/60 disabled:opacity-40"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    disabled={isoLayerVisible.every((v) => !v)}
                    onClick={() => {
                      const next = ISO_LAYERS.map(() => false);
                      isoLayerVisibleRef.current = next;
                      setIsoLayerVisible(next);
                      isoCompositeDirtyRef.current = true;
                    }}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-300 transition hover:border-slate-500 disabled:opacity-40"
                  >
                    None
                  </button>
                </div>
              </div>

              <div
                className="flex flex-col gap-1"
                onPointerLeave={() => {
                  hoveredIsoLayerRef.current = null;
                }}
              >
                {ISO_LAYERS.map((layer, idx) => {
                  const visible = isoLayerVisible[idx] !== false;
                  const swatch = activeTheme.catastrophe.isoRimHex[idx] ?? layer.color;
                  return (
                    <button
                      key={layer.id}
                      type="button"
                      aria-pressed={visible}
                      onPointerEnter={() => {
                        hoveredIsoLayerRef.current = idx;
                      }}
                      onPointerLeave={() => {
                        if (hoveredIsoLayerRef.current === idx) {
                          hoveredIsoLayerRef.current = null;
                        }
                      }}
                      onClick={() => {
                        setIsoLayerVisible((prev) => {
                          const next = [...prev];
                          next[idx] = prev[idx] === false;
                          isoLayerVisibleRef.current = next;
                          isoCompositeDirtyRef.current = true;
                          return next;
                        });
                      }}
                      className={`flex min-h-[34px] items-center justify-between gap-2 rounded border px-2.5 py-1 text-left transition ${
                        visible
                          ? 'border-slate-700 bg-slate-900 text-slate-100 hover:border-slate-500'
                          : 'border-slate-800/80 bg-slate-950/70 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={
                            visible
                              ? { backgroundColor: swatch }
                              : { border: `1.5px solid ${swatch}`, backgroundColor: 'transparent' }
                          }
                        />
                        <span className="truncate text-[11px] font-medium">
                          {idx + 1}. {layer.label}
                        </span>
                      </span>
                      {visible ? (
                        <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      )}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setActivePopover(null);
              setVectorExportTarget('catastrophe');
            }}
            className="flex min-h-[36px] items-center justify-center gap-1.5 rounded border border-cyan-500/50 bg-cyan-950/60 px-3 py-1.5 text-[11px] font-semibold text-cyan-100 transition hover:border-cyan-300 hover:bg-cyan-900/70"
          >
            <Layers className="h-3.5 w-3.5 text-cyan-300" />
            <span>Export Vector Layers (SVG)</span>
          </button>
        </div>
      ),
    },
    {
      id: 'glyphs',
      label: 'Glyphs',
      icon: (
        <span className="font-sans text-[14px] font-semibold leading-none" aria-hidden="true">
          Ω
        </span>
      ),
      badge: matrixEquations.length > 0 ? matrixEquations.length : undefined,
      content: (
        <CatastropheGlyphViewer
          nextEquationColor={
            EQUATION_COLOR_PALETTE[matrixEquations.length % EQUATION_COLOR_PALETTE.length]
          }
          resolveDropAtClientPoint={resolveGlyphDropAtClientPoint}
          onDropGlyphAtWorld={(glyph, world, presetId) =>
            handleCreateEquationFromGlyph(glyph, world, presetId)
          }
          onPlaceGlyphAtCenter={(glyph, presetId) =>
            handleCreateEquationFromGlyph(glyph, undefined, presetId)
          }
          onDraggingChange={setIsDraggingGlyph}
        />
      ),
    },
    {
      id: 'shapes',
      label: 'Shapes',
      icon: <LayoutGrid className="h-4 w-4" />,
      indicatorActive: shapeBrowserOpen,
      customSurface: true,
    },
  ];

  const activeBrowserWormhole = useMemo(() => {
    if (isCatastropheMode) {
      return (
        catastropheGraph.wormholes.find((w) => w.id === selectedGeneratorId) ??
        catastropheGraph.wormholes[0] ??
        null
      );
    }
    const selId =
      workspaceSelection &&
      (workspaceSelection.type === 'wormhole' || workspaceSelection.type === 'mouth')
        ? workspaceSelection.id
        : null;
    return (
      (selId ? graph.wormholes.find((w) => w.id === selId) : null) ??
      graph.wormholes[0] ??
      null
    );
  }, [
    isCatastropheMode,
    catastropheGraph.wormholes,
    selectedGeneratorId,
    workspaceSelection,
    graph.wormholes,
  ]);

  return (
    <DragFadeContext.Provider value={dragFadeContextValue}>
    <div className="relative h-full w-full overflow-hidden bg-[var(--theme-canvas)] text-slate-100">
      <div
        ref={containerRef}
        className={`absolute inset-0 z-0 touch-none select-none ${
          isCatastropheMode
            ? catastropheInteractionMode === 'brush' ||
              catastropheInteractionMode === 'fire' ||
              catastropheInteractionMode === 'probe' ||
              catastropheInteractionMode === 'place-equation'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
            : explorerPlaceParticles
              ? 'cursor-crosshair'
              : ''
        }`}
      />

      {/* 2D Overlay Canvas: Catastrophe Lab layers + Sticky Hexagon Telemetry Reticle */}
      <canvas
        ref={particleCanvasRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-[5] h-full w-full ${
          isCatastropheMode || (!isCatastropheMode && mathHudOpen && !isRenderingMovie)
            ? 'block'
            : 'hidden'
        }`}
      />

      {/* Catastrophe Lab Dedicated Analytical Panel (completely isolated from Wormhole Explorer) */}
      {isCatastropheMode && (
        <CatastrophePanel
          visible={showControlsOverlay}
          graph={catastropheGraph}
          onChangeGraph={handleChangeCatastropheGraph}
          activePreset={catastrophePreset}
          onSelectPreset={handleSelectCatastrophePreset}
          selectedGeneratorId={selectedGeneratorId}
          onSelectGenerator={setSelectedGeneratorId}
          orthoScale={orthoScale}
          onChangeOrthoScale={setOrthoScale}
          controlCenter={controlCenter}
          onResetControlView={handleResetControlView}
          gridDensity={controlGridDensity}
          onChangeGridDensity={setControlGridDensity}
          axisDomains={axisDomains}
          onChangeAxisDomains={setAxisDomains}
          layers={catastropheLayers}
          onChangeLayers={setCatastropheLayers}
          arrowheadStyles={arrowheadStyles}
          onChangeArrowheadStyles={setArrowheadStyles}
          interactionMode={catastropheInteractionMode}
          onChangeInteractionMode={(mode) => {
            setCatastropheInteractionMode(mode);
            if (mode !== 'probe') setCatastropheProbe(null);
            particleOverlayDirtyRef.current = true;
          }}
          particlesRunning={particlesRunning}
          onToggleParticlesRunning={() => setParticlesRunning((prev) => !prev)}
          particleCount={particleCount}
          onSpawnWavefront={handleSpawnWavefront}
          onClearParticles={handleClearParticles}
          particleSpeed={particleSpeed}
          onChangeParticleSpeed={setParticleSpeed}
          particleDamping={particleDamping}
          onChangeParticleDamping={setParticleDamping}
          particleForceSource={particleForceSource}
          onChangeParticleForceSource={setParticleForceSource}
          equationsProps={{
            viewProjection,
            evaluatedViewProjection,
            onChangeViewProjection: handleChangeViewProjection,
            onSelectViewProjectionPreset: handleSelectViewProjectionPreset,
            mathParameters,
            onChangeMathParameter: handleChangeMathParameter,
            equations: matrixEquations,
            compiledEquations: compiledEquationsMap,
            selectedEquationId,
            onSelectEquation: setSelectedEquationId,
            onAddEquation: (presetId) => handleAddEquationAt(presetId),
            onDuplicateEquation: handleDuplicateEquation,
            onUpdateEquation: handleUpdateEquation,
            onDeleteEquation: handleDeleteEquation,
            onApplyEquationPreset: handleApplyEquationPreset,
            glyphViewerOpen: activePopover === 'glyphs',
            onToggleGlyphViewer: () =>
              handleChangeActivePopover(activePopover === 'glyphs' ? null : 'glyphs'),
            graphExpressions,
            compiledGraphExpressions: compiledGraphExpressionsMap,
            selectedGraphExpressionId,
            onSelectGraphExpression: setSelectedGraphExpressionId,
            onAddGraphExpression: handleAddGraphExpression,
            presetLibraryOpen: presetLibraryTab !== null,
            onOpenPresetLibrary: (tab) => setPresetLibraryTab(tab),
            onUpdateGraphExpression: handleUpdateGraphExpression,
            onDeleteGraphExpression: handleDeleteGraphExpression,
            onOpenViewProjectionMatrixEditor: () =>
              setMatrixEditorRequest({ host: 'view-projection' }),
            onOpenEquationMatrixEditor: (equationId) =>
              setMatrixEditorRequest({ host: 'matrix-equation', equationId }),
            pleccativeView,
            onChangePleccativeView: (next) => {
              pleccativeViewRef.current = next;
              setPleccativeView(next);
              particleOverlayDirtyRef.current = true;
            },
          }}
          brushRadius={brushRadius}
          onChangeBrushRadius={setBrushRadius}
          brushStrength={brushStrength}
          onChangeBrushStrength={setBrushStrength}
          brushFalloff={brushFalloff}
          onChangeBrushFalloff={setBrushFalloff}
          paintedCellCount={paintedCellCount}
          excludedPaintedCellCount={excludedPaintedCellCount}
          totalGridCells={TARGET_VECTOR_GRID_SIZE * TARGET_VECTOR_GRID_SIZE}
          onClearPaintedField={handleClearPaintedField}
          solverSeedMode={solverSeedMode}
          onChangeSolverSeedMode={setSolverSeedMode}
          solverPace={solverPace}
          onChangeSolverPace={setSolverPace}
          isSolving={isSolving}
          onToggleSolveField={handleToggleSolveField}
          solverFitError={solverFitError}
          solverEvaluations={solverEvaluations}
          spreadsheetOpen={catastropheSpreadsheetOpen}
          onToggleSpreadsheet={() => setCatastropheSpreadsheetOpen((prev) => !prev)}
          onCreateBlankSetup={handleCreateBlankCatastropheSetup}
          metricState={metricState}
          onChangeMetricState={handleChangeMetricState}
          mathHudOpen={mathHudOpen}
          onToggleMathHud={() => setMathHudOpen((prev) => !prev)}
          onDownloadSceneJson={handleDownloadCatastropheJson}
          onUploadSceneJson={handleUploadCatastropheJson}
          onCopySceneJson={handleCopyCatastropheJson}
          onPasteSceneJson={handlePasteCatastropheJson}
          onOpenJsonEditor={() => setJsonEditorTarget('catastrophe')}
          onOpenVectorExport={() => setVectorExportTarget('catastrophe')}
          onOpenWarpSolver={() => setWarpSolverOpen(true)}
          onToggleUi={toggleUi}
        />
      )}

      {/* Catastrophe Lab Spreadsheet Data Grid (All Project Object Types) */}
      {isCatastropheMode && (
        <CatastropheSpreadsheetModal
          open={catastropheSpreadsheetOpen}
          onClose={() => setCatastropheSpreadsheetOpen(false)}
          graph={catastropheGraph}
          onChangeGraph={handleChangeCatastropheGraph}
          selectedGeneratorId={selectedGeneratorId}
          onSelectGenerator={setSelectedGeneratorId}
          axisDomains={axisDomains}
          onChangeAxisDomains={setAxisDomains}
          orthoScale={orthoScale}
          onChangeOrthoScale={setOrthoScale}
          controlCenter={controlCenter}
          onChangeControlCenter={(nextCenter) => {
            controlCenterRef.current = nextCenter;
            setControlCenter(nextCenter);
            particleOverlayDirtyRef.current = true;
            dirtyRef.current = true;
          }}
          gridDensity={controlGridDensity}
          onChangeGridDensity={setControlGridDensity}
          viewportSize={catastropheViewportSize}
          onResetControlView={handleResetControlView}
          onCreateBlankSetup={handleCreateBlankCatastropheSetup}
          graphExpressions={graphExpressions}
          compiledGraphExpressions={compiledGraphExpressionsMap}
          selectedGraphExpressionId={selectedGraphExpressionId}
          onSelectGraphExpression={setSelectedGraphExpressionId}
          onAddGraphExpression={handleAddGraphExpression}
          onDuplicateGraphExpression={handleDuplicateGraphExpression}
          onUpdateGraphExpression={handleUpdateGraphExpression}
          onDeleteGraphExpression={handleDeleteGraphExpression}
          onOpenPresetLibrary={(tab) => setPresetLibraryTab(tab)}
          viewProjection={viewProjection}
          evaluatedViewProjection={evaluatedViewProjection}
          onChangeViewProjection={handleChangeViewProjection}
          onSelectViewProjectionPreset={handleSelectViewProjectionPreset}
          matrixEquations={matrixEquations}
          compiledEquations={compiledEquationsMap}
          selectedEquationId={selectedEquationId}
          onSelectEquation={setSelectedEquationId}
          onAddEquation={(presetId) => handleAddEquationAt(presetId)}
          onDuplicateEquation={handleDuplicateEquation}
          onUpdateEquation={handleUpdateEquation}
          onDeleteEquation={handleDeleteEquation}
          mathParameters={mathParameters}
          onChangeMathParameter={handleChangeMathParameter}
          layers={catastropheLayers}
          onChangeLayers={setCatastropheLayers}
          arrowheadStyles={arrowheadStyles}
          onChangeArrowheadStyles={setArrowheadStyles}
          targetGrid={targetGridRef.current}
          targetGridVersion={targetGridVersionRef.current}
          paintedCellCount={paintedCellCount}
          excludedPaintedCellCount={excludedPaintedCellCount}
          brushRadius={brushRadius}
          onChangeBrushRadius={setBrushRadius}
          brushStrength={brushStrength}
          onChangeBrushStrength={setBrushStrength}
          brushFalloff={brushFalloff}
          onChangeBrushFalloff={setBrushFalloff}
          solverSeedMode={solverSeedMode}
          onChangeSolverSeedMode={setSolverSeedMode}
          solverPace={solverPace}
          onChangeSolverPace={setSolverPace}
          solverFitError={solverFitError}
          solverEvaluations={solverEvaluations}
          onClearPaintedField={handleClearPaintedField}
          getParticlesSnapshot={() => particlesRef.current}
          particleCount={particleCount}
          particlesRunning={particlesRunning}
          onToggleParticlesRunning={() => setParticlesRunning((prev) => !prev)}
          particleSpeed={particleSpeed}
          onChangeParticleSpeed={setParticleSpeed}
          particleDamping={particleDamping}
          onChangeParticleDamping={setParticleDamping}
          particleForceSource={particleForceSource}
          onChangeParticleForceSource={setParticleForceSource}
          onSpawnWavefront={handleSpawnWavefront}
          onClearParticles={handleClearParticles}
          metricState={metricState}
          onChangeMetricState={handleChangeMetricState}
        />
      )}

      {/* Catastrophe Lab Preset Library Popup (Graphs, Matrix Equations, future Particles & Manifolds) */}
      {isCatastropheMode && (
        <CatastrophePresetLibraryModal
          open={presetLibraryTab !== null}
          initialObjectType={presetLibraryTab ?? 'graph-expressions'}
          onClose={() => setPresetLibraryTab(null)}
          onAddGraphPreset={handleAddGraphPreset}
          onAddMatrixEquationPreset={(presetId) => handleAddEquationAt(presetId)}
        />
      )}

      {/* Catastrophe Lab Warp-to-SDF Inverse Solver Modal */}
      {isCatastropheMode && (
        <WarpFitSolverModal
          open={warpSolverOpen}
          onClose={() => setWarpSolverOpen(false)}
          existingGeneratorCount={catastropheGraph.wormholes.length}
          lastSessionPins={lastWarpSolverPins}
          onSaveSessionPins={setLastWarpSolverPins}
          onCommitCandidate={(candidate, mode) => {
            const { graph: nextGraph, generator } = applyCandidateToGraph(
              catastropheGraph,
              candidate,
              mode
            );
            handleChangeCatastropheGraph(nextGraph);
            setSelectedGeneratorId(generator.id);
          }}
        />
      )}

      {/* Catastrophe Lab 4-Mode Pop-up Matrix Editor (View Projection & Placed Equations) */}
      {isCatastropheMode && (
        <MatrixEditorModal
          open={activeMatrixEditor !== null}
          target={activeMatrixEditor?.target ?? null}
          initialCells={activeMatrixEditor?.initialCells ?? null}
          params={mathParamValues}
          onCancel={() => setMatrixEditorRequest(null)}
          onApply={handleApplyMatrixEditor}
        />
      )}

      {/* Top-Left Observer Badge + System Cluster (Mode, Palette, Help, Hide UI) */}
      {showControlsOverlay && (
        <SystemCluster
          appMode={appMode}
          onSwitchAppMode={handleSwitchAppMode}
          activeTheme={activeTheme}
          onSelectPalette={handleSelectPalette}
          activePopover={activePopover}
          onChangePopover={handleChangeActivePopover}
          onHideUi={toggleUi}
          universes={graph.universes}
          activeUniverseIndex={safeRoomIndex}
          onSwapObserverUniverse={handleSwapObserverUniverse}
          positionClassName={isCatastropheMode ? 'left-[21.5rem] top-4' : 'left-4 top-4'}
        />
      )}

      {/* Multiverse Architect Workspace Drawer (Explorer only) */}
      <MultiverseWorkspaceDrawer
        open={!isCatastropheMode && workspaceOpen && showControlsOverlay}
        onClose={() => setWorkspaceOpen(false)}
        graph={graph}
        onChangeGraph={handleMutateGraph}
        activePreset={activePreset}
        onLoadPreset={handleSelectPreset}
        activeUniverseIndex={safeRoomIndex}
        onTeleportToUniverse={handleTeleportToUniverse}
        onFrameMouth={(uIdx, pos, rad) => frameMouthRef.current(uIdx, pos, rad)}
        selection={workspaceSelection}
        onSelect={setWorkspaceSelection}
        overlaps={overlaps}
        skyMetaById={skyMetaById}
        onUploadUniverseSky={(id, file) => uploadUniverseSkyRef.current(id, file)}
        onClearUniverseSky={(id) => clearUniverseSkyRef.current(id)}
        onDeleteUniverseCleanup={(id) => clearUniverseSkyRef.current(id)}
        keyframes={keyframes}
        onImportGraph={handleImportGraph}
        onOpenJsonEditor={() => setJsonEditorTarget('explorer')}
        onPreviewGridLine={handlePreviewGridLine}
        activeTheme={activeTheme}
      />

      {/* SDF & Polyhedra Visual Thumbnail Browser */}
      <ShapeBrowserModal
        open={shapeBrowserOpen}
        selectedShapeId={activeBrowserWormhole?.shape ?? 0}
        accent={isCatastropheMode ? 'cyan' : 'fuchsia'}
        targetLabel={activeBrowserWormhole?.name}
        onSelectShape={(shapeId) => {
          if (!activeBrowserWormhole) return;
          if (isCatastropheMode) {
            handleChangeCatastropheGraph({
              ...catastropheGraph,
              wormholes: catastropheGraph.wormholes.map((w) =>
                w.id === activeBrowserWormhole.id ? { ...w, shape: shapeId } : w
              ),
            });
          } else {
            updateWormholeById(activeBrowserWormhole.id, (wh) => ({
              ...wh,
              shape: shapeId,
            }));
          }
        }}
        onClose={() => setShapeBrowserOpen(false)}
      />

      {/* Inline Dual-Mode Scene JSON Editor Modal (Tree + CodeMirror 6) */}
      <SceneJsonEditorModal
        open={jsonEditorTarget !== null}
        onClose={() => setJsonEditorTarget(null)}
        title={
          jsonEditorTarget === 'catastrophe'
            ? 'Catastrophe Lab Scene JSON'
            : 'Wormhole Explorer Scene JSON'
        }
        subtitle={
          jsonEditorTarget === 'catastrophe'
            ? 'Edit generators, regimes, axis domains, layers & metric settings in Tree or Code view'
            : 'Edit universes, wormhole mouths, camera pose, keyframes & render settings in Tree or Code view'
        }
        accent={jsonEditorTarget === 'catastrophe' ? 'cyan' : 'fuchsia'}
        getLiveSceneJson={() =>
          jsonEditorTarget === 'catastrophe'
            ? buildCatastropheSceneJson()
            : buildExplorerSceneJson()
        }
        validateJson={(jsonText) => {
          try {
            if (jsonEditorTarget === 'catastrophe') {
              parseCatastropheLabSceneJson(jsonText);
            } else {
              parseWormholeExplorerSceneJson(jsonText);
            }
            return null;
          } catch (err) {
            return err instanceof Error ? err.message : 'Invalid scene JSON.';
          }
        }}
        onApplyJson={(jsonText) => {
          if (jsonEditorTarget === 'catastrophe') {
            applyCatastropheSceneJson(jsonText);
          } else {
            applyExplorerSceneJson(jsonText);
          }
        }}
        onDownloadJson={(jsonText) => {
          if (jsonEditorTarget === 'catastrophe') {
            const modeSlug = metricStateRef.current.solverMode === 'metric' ? 'metric' : 'sdf';
            triggerJsonFileDownload(jsonText, `catastrophe-lab-${modeSlug}-scene`);
          } else {
            triggerJsonFileDownload(jsonText, 'wormhole-explorer-scene');
            setExplorerJsonSaved(true);
          }
        }}
      />

      {/* Raw-Layer Vector Export Modal (SVG / 2× PNG) for Explorer & Catastrophe Lab */}
      <VectorExportModal
        open={vectorExportTarget !== null}
        onClose={() => setVectorExportTarget(null)}
        mode={vectorExportTarget ?? 'explorer'}
        isMetricMode={metricState.solverMode === 'metric'}
        accent={vectorExportTarget === 'catastrophe' ? 'cyan' : 'fuchsia'}
        viewportAspect={
          containerRef.current
            ? (containerRef.current.clientWidth || 1600) /
              Math.max(containerRef.current.clientHeight || 900, 1)
            : 16 / 9
        }
        initialCatastropheLayers={initialCatastropheVectorLayers}
        initialExplorerLayers={initialExplorerVectorLayers}
        hasPaintedField={paintedCellCount > 0}
        hasParticles={particleCount > 0}
        hasAnimationPath={keyframes.length >= 2}
        filenamePrefix={
          vectorExportTarget === 'catastrophe'
            ? metricState.solverMode === 'metric'
              ? 'catastrophe-metric-layers'
              : 'catastrophe-lab-layers'
            : 'wormhole-explorer-layers'
        }
        generateSvg={(opts) => {
          if (vectorExportTarget === 'catastrophe') {
            return exportCatastropheLabSvg({
              width: opts.width,
              height: opts.height,
              transparentBackground: opts.transparentBackground,
              detail: opts.detail,
              colorMode: opts.colorMode,
              strokeScale: opts.strokeScale,
              theme: activeTheme,
              graph: catastropheGraphRef.current,
              controlCenter: controlCenterRef.current,
              orthoScale: orthoScaleRef.current,
              gridDensity: controlGridDensityRef.current,
              axisDomains: axisDomainsRef.current,
              metricState: metricStateRef.current,
              targetGrid: targetGridRef.current,
              particles: particlesRef.current,
              viewProj: evaluatedViewProjRef.current.mat,
              viewProjInv: evaluatedViewProjRef.current.inv,
              matrixEquations: matrixEquationsRef.current,
              mathParameterValues: mathParamValuesRef.current,
              maxSteps,
              maxCrossings,
              layers: opts.catastropheLayers,
            });
          }

          const livePose = captureKeyframeRef.current();
          return exportWormholeExplorerSvg({
            width: opts.width,
            height: opts.height,
            transparentBackground: opts.transparentBackground,
            detail: opts.detail,
            colorMode: opts.colorMode,
            strokeScale: opts.strokeScale,
            theme: activeTheme,
            graph: graphRef.current,
            activeUniverseIndex: safeRoomIndex,
            cameraPosition: livePose ? livePose.position : [hud.x, hud.y, hud.z],
            cameraQuaternion: livePose ? livePose.quaternion : [0, 0, 0, 1],
            maxSteps,
            maxCrossings,
            keyframes,
            interpolationMode: interpMode,
            slowAtThroat,
            layers: opts.explorerLayers,
          });
        }}
      />

      {/* Restore UI button (only chrome visible when Hide UI is active) */}
      {!isUiVisible && !isRenderingMovie && (
        <button
          type="button"
          onClick={toggleUi}
          className="absolute right-4 top-4 z-40 flex items-center gap-2 rounded-full border border-fuchsia-500/60 bg-[var(--theme-panel)] px-3.5 py-1.5 text-xs font-semibold text-fuchsia-100 shadow-2xl transition hover:border-fuchsia-400 active:scale-95"
          title="Restore user interface (or press Shift)"
        >
          <Eye className="h-3.5 w-3.5 text-fuchsia-300" />
          <span>Show UI</span>
          <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-200">
            Shift
          </kbd>
        </button>
      )}

      {/* Single Offline Movie Render Progress HUD (replaces Animate bar while rendering) */}
      {renderStatus?.active && (
        <div className="pointer-events-none absolute bottom-4 left-4 z-40">
          <MovieRenderProgressHud
            renderStatus={renderStatus}
            onCancel={handleCancelRender}
          />
        </div>
      )}

      {/* Bottom-Center Dock (shared by Wormhole Explorer and Catastrophe Lab) */}
      {showControlsOverlay && (
        <Dock
          tools={isCatastropheMode ? catastropheDockTools : explorerDockTools}
          activeId={activePopover}
          onActiveChange={handleChangeActivePopover}
          popoverDimmed={isCatastropheMode && activePopover === 'glyphs' && isDraggingGlyph}
          popoverSubtitles={{
            multiverse: `${graph.universes.length}U · ${graph.wormholes.length}W`,
            render:
              diagnosticMode === 1
                ? 'Phase + |det J|'
                : diagnosticMode === 2
                  ? 'RGBA Float'
                  : undefined,
            particles:
              explorerParticleCount > 0 ? `${explorerParticleCount} active` : '3D rolling balls',
            glyphs: `${MATH_GLYPH_CATALOG.length} symbols`,
          }}
          aboveDockSlot={
            !isCatastropheMode && activePopover === 'animate' ? (
              <AnimateBar
                graph={graph}
                activeTheme={activeTheme}
                keyframes={keyframes}
                timeline={timeline}
                routeChainLabel={routeChainLabel}
                interpMode={interpMode}
                onChangeInterpMode={setInterpMode}
                slowAtThroat={slowAtThroat}
                onToggleSlowAtThroat={() => setSlowAtThroat((prev) => !prev)}
                durationSec={durationSec}
                durationInput={durationInput}
                onChangeDurationInput={(raw) => {
                  setDurationInput(raw);
                  const parsed = parseFloat(raw);
                  if (Number.isFinite(parsed) && parsed > 0) {
                    setDurationSec(clamp(parsed, 0.5, 60));
                  }
                }}
                onBlurDurationInput={() => {
                  const parsed = parseFloat(durationInput);
                  const safe = Number.isFinite(parsed) ? clamp(parsed, 0.5, 60) : 6;
                  setDurationSec(safe);
                  setDurationInput(String(safe));
                }}
                movieFormat={movieFormat}
                onChangeMovieFormat={setMovieFormat}
                animProgress={animProgress}
                isPlayingAnim={isPlayingAnim}
                loopAnim={loopAnim}
                onTogglePlay={handleTogglePlay}
                onToggleLoop={() => setLoopAnim((prev) => !prev)}
                onScrub={handleScrub}
                onAddKeyframe={handleAddKeyframe}
                onGenerateAutoTour={handleGenerateAutoTour}
                onUpdateKeyframe={handleUpdateKeyframe}
                onMoveKeyframe={handleMoveKeyframe}
                onDeleteKeyframe={handleDeleteKeyframe}
                onJumpToKeyframe={handleJumpToKeyframe}
                onClearKeyframes={handleClearKeyframes}
                onRenderMovie={handleRenderMovie}
                renderNotice={renderNotice}
                popoverOpen={animatePopoverOpen}
                onTogglePopover={() => setAnimatePopoverOpen((prev) => !prev)}
                onClosePopover={() => setAnimatePopoverOpen(false)}
              />
            ) : undefined
          }
          ariaLabel={isCatastropheMode ? 'Catastrophe Lab dock' : 'Wormhole Explorer dock'}
        />
      )}

      {/* Dual Bottom-Corner Virtual Touch Sticks (Explorer only, toggled from Navigate) */}
      {!isCatastropheMode && showControlsOverlay && virtualSticksEnabled && (
        <VirtualSticks stickRef={virtualStickRef} />
      )}

      {/* Unified Top-Right Math Telemetry HUD & Stacked Sheet Probe (Both Explorer & Catastrophe Lab) */}
      {!isRenderingMovie && showControlsOverlay && (
        <div className="pointer-events-none absolute right-4 top-4 z-20 flex flex-col items-end gap-2">
          <MathTelemetryHud
            open={mathHudOpen}
            onToggleOpen={() => setMathHudOpen((prev) => !prev)}
            appMode={appMode}
            metricState={metricState}
            sample={mathTelemetry}
            stickyCursor={mathCursorSticky}
            onToggleStickyCursor={() => setMathCursorSticky((prev) => !prev)}
            onRecenterCursor={handleRecenterMathCursor}
            sdfGeneratorCount={catastropheGraph.wormholes.length}
            explorerUniverseCount={graph.universes.length}
            explorerWormholeCount={graph.wormholes.length}
            explorerActiveUniverseName={activeUniverse?.name ?? 'Universe A'}
            explorerCameraPos={[hud.x, hud.y, hud.z]}
            explorerClearance={clearance}
            explorerDebugLines={explorerDebugLines}
          />
          {isCatastropheMode &&
            metricState.solverMode === 'sdf' &&
            catastropheInteractionMode === 'probe' && (
              <CatastropheProbeCard
                stacked
                sample={catastropheProbe}
                axisDomains={axisDomains}
                arrowheadStyle={arrowheadStyles.probeResult}
              />
            )}
          {!mathHudOpen &&
            isCatastropheMode &&
            metricState.solverMode === 'sdf' &&
            !catastropheIso &&
            catastropheReadout &&
            catastropheInteractionMode !== 'probe' && (
              <div
                aria-live="polite"
                className="pointer-events-none hidden max-w-[calc(100vw-24rem)] items-center gap-2 rounded border border-slate-800/90 bg-[var(--theme-panel)]/92 px-2.5 py-1.5 font-mono text-[10px] text-slate-200 tabular-nums sm:flex"
              >
                {catastropheReadout.source === 'particle' && catastropheReadout.regimeId && (
                  <span className="text-cyan-300">
                    Probe [{catastropheReadout.regimeId}]
                  </span>
                )}
                {catastropheReadout.source === 'launch' && (
                  <span className="text-amber-300">Launch</span>
                )}
                <span>
                  <span className="text-slate-400">
                    {axisDomains.x.label.trim() || 'X'}:
                  </span>{' '}
                  <span className="text-slate-100">
                    {formatAxisValue(
                      simToReal(
                        catastropheReadout.worldX,
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.x
                      ),
                      axisDomains.x
                    )}
                  </span>
                </span>
                <span className="text-slate-600">|</span>
                <span>
                  <span className="text-slate-400">
                    {axisDomains.y.label.trim() || 'Y'}:
                  </span>{' '}
                  <span className="text-slate-100">
                    {formatAxisValue(
                      simToReal(
                        catastropheReadout.worldY,
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.y
                      ),
                      axisDomains.y
                    )}
                  </span>
                </span>
                <span className="text-slate-600">|</span>
                <span>
                  <span className="text-slate-400">
                    {catastropheReadout.source === 'launch' ? 'Vec:' : 'Drift:'}
                  </span>{' '}
                  <span className="text-amber-300">
                    {formatAxisDelta(
                      simDeltaToReal(
                        catastropheReadout.driftX,
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.x
                      ),
                      axisDomains.x
                    )}
                    ,{' '}
                    {formatAxisDelta(
                      simDeltaToReal(
                        catastropheReadout.driftY,
                        DEFAULT_CALIBRATION_SPAN,
                        axisDomains.y
                      ),
                      axisDomains.y
                    )}
                  </span>
                </span>
              </div>
            )}
        </div>
      )}

      {/* Catastrophe Lab Calibrated Axis Rulers */}
      {isCatastropheMode && showControlsOverlay && !catastropheIso && (
        <>

          <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-3 font-mono text-[10px] text-slate-400/90 tabular-nums sm:flex">
            <span>
              {formatAxisValue(
                simToReal(
                  controlCenter[0] - orthoScale,
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.x
                ),
                axisDomains.x
              )}
            </span>
            <span className="h-px w-8 bg-slate-700/80" />
            <span className="uppercase tracking-wider text-slate-200">
              {axisDomains.x.label.trim() || 'X Control'}
            </span>
            <span className="text-cyan-300/90">
              {formatAxisValue(
                simToReal(
                  controlCenter[0],
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.x
                ),
                axisDomains.x
              )}
            </span>
            <span className="h-px w-8 bg-slate-700/80" />
            <span>
              {formatAxisValue(
                simToReal(
                  controlCenter[0] + orthoScale,
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.x
                ),
                axisDomains.x
              )}
            </span>
          </div>

          <div className="pointer-events-none absolute right-4 top-1/2 z-10 hidden -translate-y-1/2 flex-col items-center gap-2 font-mono text-[10px] text-slate-400/90 tabular-nums sm:flex">
            <span>
              {formatAxisValue(
                simToReal(
                  controlCenter[1] + orthoScale,
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.y
                ),
                axisDomains.y
              )}
            </span>
            <span className="h-6 w-px bg-slate-700/80" />
            <span className="uppercase tracking-wider text-slate-200 [writing-mode:vertical-rl]">
              {axisDomains.y.label.trim() || 'Y Control'}
            </span>
            <span className="text-cyan-300/90">
              {formatAxisValue(
                simToReal(
                  controlCenter[1],
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.y
                ),
                axisDomains.y
              )}
            </span>
            <span className="h-6 w-px bg-slate-700/80" />
            <span>
              {formatAxisValue(
                simToReal(
                  controlCenter[1] - orthoScale,
                  DEFAULT_CALIBRATION_SPAN,
                  axisDomains.y
                ),
                axisDomains.y
              )}
            </span>
          </div>
        </>
      )}

      {isCatastropheMode && metricState.solverMode === 'sdf' && !catastropheIso && (
        <CatastropheSheetLegend
          arrowheadStyles={arrowheadStyles}
          legendColors={activeTheme.catastrophe.legend}
        />
      )}
      {isCatastropheMode && catastropheIso && metricState.solverMode === 'sdf' && (
        <CatastropheIsoToolbar
          mode={isoRayMode}
          onChangeMode={(nextMode) => {
            isoRayModeRef.current = nextMode;
            setIsoRayMode(nextMode);
            if (nextMode === 'inverse') {
              isoPulseStartSecRef.current = performance.now() * 0.001;
            }
            isoRayDirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
          }}
          forwardBundle3x3={isoForwardBundle3x3}
          onToggleForwardBundle3x3={() => {
            const next = !isoForwardBundle3x3Ref.current;
            isoForwardBundle3x3Ref.current = next;
            setIsoForwardBundle3x3(next);
            isoRayDirtyRef.current = true;
          }}
          forwardGridSnap={isoForwardGridSnap}
          onToggleForwardGridSnap={() => {
            const next = !isoForwardGridSnapRef.current;
            isoForwardGridSnapRef.current = next;
            setIsoForwardGridSnap(next);
          }}
          inverseRadius={isoInverseRadius}
          onChangeInverseRadius={(r) => {
            isoInverseRadiusRef.current = r;
            setIsoInverseRadius(r);
            isoRayDirtyRef.current = true;
          }}
          inversePulseDir={isoInversePulseDir}
          onToggleInversePulseDir={() => {
            const next = isoInversePulseDirRef.current === 'down' ? 'up' : 'down';
            isoInversePulseDirRef.current = next;
            setIsoInversePulseDir(next);
            isoPulseStartSecRef.current = performance.now() * 0.001;
            particleOverlayDirtyRef.current = true;
          }}
          curtainAxis={isoCurtainAxis}
          onChangeCurtainAxis={(axis) => {
            isoCurtainAxisRef.current = axis;
            setIsoCurtainAxis(axis);
            isoRayDirtyRef.current = true;
          }}
          curtainSlice={isoCurtainSlice}
          curtainSpan={Math.max(0.5, orthoScale * 0.9)}
          onChangeCurtainSlice={(pos) => {
            isoCurtainSliceRef.current = pos;
            setIsoCurtainSlice(pos);
            isoRayDirtyRef.current = true;
          }}
          curtainRayCount={isoCurtainRayCount}
          onChangeCurtainRayCount={(count) => {
            isoCurtainRayCountRef.current = count;
            setIsoCurtainRayCount(count);
            isoRayDirtyRef.current = true;
          }}
          curtainWidth={isoCurtainWidth}
          onChangeCurtainWidth={(width) => {
            isoCurtainWidthRef.current = width;
            setIsoCurtainWidth(width);
            isoRayDirtyRef.current = true;
          }}
          pinned={isoRayPinned}
          onTogglePinned={() => {
            const next = !isoRayPinnedRef.current;
            isoRayPinnedRef.current = next;
            setIsoRayPinned(next);
            if (next) {
              if (isoPlumbProbeRef.current) {
                isoPlumbPinnedXYRef.current = [
                  isoPlumbProbeRef.current.worldXY[0],
                  isoPlumbProbeRef.current.worldXY[1],
                ];
              } else if (isoRaySelectionRef.current?.kind === 'forward') {
                isoPlumbPinnedXYRef.current = [...isoRaySelectionRef.current.startXY];
              } else if (isoRaySelectionRef.current?.kind === 'inverse') {
                isoPlumbPinnedXYRef.current = [...isoRaySelectionRef.current.targetXY];
              }
            } else {
              isoPlumbPinnedXYRef.current = null;
            }
            particleOverlayDirtyRef.current = true;
          }}
          rayCount={isoRaySummary.rayCount}
          branchCount={isoRaySummary.branchCount}
          isDark={activeTheme.isDark}
          onClear={() => {
            isoRaySelectionRef.current = null;
            isoActiveRaysRef.current = [];
            isoPlumbPinnedXYRef.current = null;
            isoPlumbProbeRef.current = null;
            isoRayPinnedRef.current = false;
            setIsoRayPinned(false);
            isoRaySummaryRef.current = { rayCount: 0, branchCount: 0 };
            setIsoRaySummary({ rayCount: 0, branchCount: 0 });
            if (isoRayModeRef.current === 'curtain') {
              isoRayModeRef.current = 'forward';
              setIsoRayMode('forward');
            }
            particleOverlayDirtyRef.current = true;
          }}
          yawDeg={isoYawDeg}
          pitchDeg={isoPitchDeg}
          zoom={isoZoom}
          onStepZoom={(factor) => {
            const next = clampIsoZoom(isoZoomRef.current * factor);
            isoZoomRef.current = next;
            setIsoZoom(next);
            isoCompositeDirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
          }}
          onStepYaw={(deltaDeg) => {
            const next = normalizeIsoYawDeg(isoYawDegRef.current + deltaDeg);
            isoYawDegRef.current = next;
            setIsoYawDeg(next);
            isoCompositeDirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
          }}
          onResetCamera={() => {
            isoYawDegRef.current = ISO_DEFAULT_YAW_DEG;
            isoPitchDegRef.current = ISO_DEFAULT_PITCH_DEG;
            isoZoomRef.current = ISO_DEFAULT_ZOOM;
            setIsoYawDeg(ISO_DEFAULT_YAW_DEG);
            setIsoPitchDeg(ISO_DEFAULT_PITCH_DEG);
            setIsoZoom(ISO_DEFAULT_ZOOM);
            isoCompositeDirtyRef.current = true;
            particleOverlayDirtyRef.current = true;
          }}
        />
      )}

      {isCatastropheMode && catastropheIso && (
        <div
          aria-label="Isometric plane labels"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        >
          {ISO_LAYERS.map((layer, layerIndex) => {
            const { width: vw, height: vh } = catastropheViewportSize;
            const isoStackOpts: IsoStackOptions = {
              spread: isoSpread,
              pairVectors: isoPairVectors,
              riemannFold: isoRiemannFold,
              yawDeg: isoYawDeg,
              pitchDeg: isoPitchDeg,
              zoom: isoZoom,
            };
            const { cornerX, cornerY } = isometricLayerAnchor(
              layerIndex,
              vw,
              vh,
              isoStackOpts
            );
            const clampedCornerX = Math.max(14, Math.min(vw - 14, cornerX));
            const roomOnRight = vw - clampedCornerX;
            const tuckRight = roomOnRight < 224;
            const leaderLen = tuckRight ? 10 : 18;
            // When paired vectors share Z with layers 0 & 1, or spread is very low, keep callouts cleanly separated
            const isPairedVector = isoPairVectors && (layerIndex === 5 || layerIndex === 6);
            const labelLeft = tuckRight
              ? Math.max(16, vw - 228 - (isPairedVector ? 12 : 0))
              : clampedCornerX + leaderLen + 4 + (isPairedVector ? 12 : 0);
            const lowSpreadBlend = Math.max(0, 1 - isoSpread / 0.55);
            const fanCenterY = vh * 0.5;
            const fanY = fanCenterY - (layerIndex - 3) * 34;
            const pairedY = cornerY + (isPairedVector ? 18 : 0);
            const rawLabelY = pairedY * (1 - lowSpreadBlend) + fanY * lowSpreadBlend;
            const clampedY = Math.max(20, Math.min(vh - 20, rawLabelY));
            const anchorY = Math.max(18, Math.min(vh - 18, cornerY));
            const isVisible = isoLayerVisible[layerIndex] !== false;
            const layerColor = activeTheme.catastrophe.isoRimHex[layerIndex] ?? layer.color;
            return (
              <React.Fragment key={layer.id}>
                {/* Corner registration dot + leader line touching the actual sheet */}
                <svg
                  className="absolute inset-0 h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  <line
                    x1={clampedCornerX}
                    y1={anchorY}
                    x2={tuckRight ? labelLeft - 2 : labelLeft - 4}
                    y2={clampedY}
                    stroke={layerColor}
                    strokeOpacity={isVisible ? 0.78 : 0.28}
                    strokeWidth={isVisible ? 1.15 : 1}
                    strokeDasharray={isVisible ? undefined : '3 3'}
                  />
                  <circle
                    cx={clampedCornerX}
                    cy={anchorY}
                    r={2.5}
                    fill={isVisible ? layerColor : 'none'}
                    stroke={layerColor}
                    strokeOpacity={isVisible ? 1 : 0.45}
                    strokeWidth={isVisible ? 0 : 1.1}
                  />
                </svg>

                {/* Interactive inline toggle anchored directly beside this plane (with Hover-to-Solo) */}
                <button
                  type="button"
                  aria-pressed={isVisible}
                  aria-label={`${isVisible ? 'Hide' : 'Show'} ${layer.label} layer`}
                  title={`${isVisible ? 'Click to hide' : 'Click to show'} "${layer.label}" · Hover to solo · Double-click to isolate`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerEnter={() => {
                    hoveredIsoLayerRef.current = layerIndex;
                  }}
                  onPointerLeave={() => {
                    if (hoveredIsoLayerRef.current === layerIndex) {
                      hoveredIsoLayerRef.current = null;
                    }
                  }}
                  onClick={() => {
                    setIsoLayerVisible((prev) => {
                      const next = [...prev];
                      next[layerIndex] = prev[layerIndex] === false;
                      isoLayerVisibleRef.current = next;
                      isoCompositeDirtyRef.current = true;
                      return next;
                    });
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setIsoLayerVisible((prev) => {
                      const isOnlyThisVisible = prev.every(
                        (v, idx) => (idx === layerIndex ? v : !v)
                      );
                      const next = isOnlyThisVisible
                        ? ISO_LAYERS.map(() => true)
                        : ISO_LAYERS.map((_, idx) => idx === layerIndex);
                      isoLayerVisibleRef.current = next;
                      isoCompositeDirtyRef.current = true;
                      return next;
                    });
                  }}
                  style={{
                    left: `${labelLeft}px`,
                    top: `${clampedY}px`,
                    transform: 'translateY(-50%)',
                  }}
                  className={`pointer-events-auto absolute flex max-w-[222px] cursor-pointer items-center gap-1.5 rounded border px-1.5 py-0.5 text-left leading-tight transition ${
                    isVisible
                      ? tuckRight
                        ? 'border-slate-700/85 bg-[var(--theme-panel)]/94 hover:border-slate-500'
                        : 'border-slate-800/80 bg-[var(--theme-panel)]/85 hover:border-slate-600 hover:bg-[var(--theme-panel)]/95'
                      : 'border-slate-800/50 bg-[var(--theme-panel)]/55 opacity-55 hover:border-slate-700 hover:opacity-85'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-sm transition"
                    style={
                      isVisible
                        ? { backgroundColor: layerColor }
                        : { border: `1.5px solid ${layerColor}`, backgroundColor: 'transparent' }
                    }
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`flex items-baseline gap-1 font-mono text-[9.5px] font-semibold ${
                        isVisible ? 'text-slate-100' : 'text-slate-500 line-through'
                      }`}
                    >
                      <span className="text-slate-500 no-underline">{layerIndex + 1}</span>
                      <span className="truncate">{layer.label}</span>
                    </div>
                    <div
                      className={`truncate font-mono text-[8.5px] ${
                        isVisible ? 'text-slate-400' : 'text-slate-600'
                      }`}
                    >
                      {layer.description}
                    </div>
                  </div>
                  {isVisible ? (
                    <Eye className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                  ) : (
                    <EyeOff className="h-3 w-3 shrink-0 text-slate-600" aria-hidden="true" />
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
      {/* Sheet probe card is stacked inside the unified top-right telemetry container above */}

      {shaderError && (
        <div className="absolute bottom-20 right-4 z-20 max-w-sm rounded-lg border border-red-500/50 bg-red-950/95 p-3 text-[11px] text-red-100 shadow-xl">
          <div>{shaderError}</div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-2 rounded border border-red-400/50 bg-red-900/80 px-2.5 py-1 text-[10px] font-medium text-red-50 transition hover:bg-red-800/90"
          >
            Reload Page
          </button>
        </div>
      )}
    </div>
    </DragFadeContext.Provider>
  );
};

