import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Box,
  Check,
  Clapperboard,
  Compass,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  GitBranch,
  Moon,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Sigma,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  buildWormholeFragmentShader,
  normalizeActiveShapeIds,
  WORMHOLE_VERTEX_SHADER,
} from './wormholeShader';
import { CATASTROPHE_ISO_FRAGMENT_SHADER } from './catastropheIsoShader';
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
import { MathTelemetryHud } from './MathTelemetryHud';
import { GridLineOverridesEditor } from './GridLineOverridesEditor';
import {
  WORMHOLE_SHAPE_CATEGORIES,
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../utils/wormholeSdf';
import {
  applyPaletteThemeToDocument,
  getPaletteTheme,
  loadSavedPaletteId,
  PALETTES as PHOTOGRAPHIC_PALETTES,
  savePaletteId,
  type ResolvedPaletteTheme,
} from '../utils/paletteTheme';
import {
  buildMultiverseTimeline,
  computeRenderDimensions,
  generateMultiverseTourKeyframes,
  INTERPOLATION_OPTIONS,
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
  createPresetMultiverseGraph,
  crossMouthWorld,
  detectMouthOverlaps,
  findNearestMouthInUniverse,
  MULTIVERSE_PRESETS,
  packMultiverseToFloatBuffers,
  type CatastropheLabPresetId,
  type GridLineColorOverrides,
  type MultiverseGraph,
  type MultiversePresetId,
  type SerializedCameraKeyframe,
  type UniverseNode,
  type UniverseSkyMode,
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
  createDefaultMetricState,
  evalExplorerRayTelemetry,
  evalMetricTelemetry,
  evalSdfJacobianTelemetry,
  type CatastropheMetricState,
  type MathTelemetrySample,
} from '../utils/catastropheMetric';
import {
  DEFAULT_ISO_LAYER_VISIBILITY,
  ISO_GAP_CSS_PX,
  ISO_LAYERS,
  isoLayerVisibilityMask,
  isometricLayerAnchor,
  isometricScale,
  isometricSourcePixel,
} from '../utils/catastropheIso';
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
  disposeOverlayGroup,
  syncWormholeOverlayGroup,
} from '../utils/wormholeOverlay3d';
import {
  AdaptiveRenderScaleMonitor,
  computeEffectivePixelRatio,
  DEFAULT_RENDER_QUALITY,
  MIN_RENDER_QUALITY,
} from '../utils/wormholePerfMonitor';
import {
  serializeCatastropheLabScene,
  serializeWormholeExplorerScene,
  triggerJsonFileDownload,
} from '../utils/sceneExportJson';

const DEFAULT_POSITION: [number, number, number] = [0, 0, 3];
const DEFAULT_RADIUS = 1;
const DEFAULT_SHAPE: WormholeShapeId = 0;
const DEFAULT_SHAPE_SCALE: [number, number, number] = [1, 1, 1];
const DEFAULT_GRAVITY = 0.5;
const DEFAULT_STEPS = 80;
const DEFAULT_MAX_CROSSINGS = 8;
const DEFAULT_QUALITY = DEFAULT_RENDER_QUALITY;
const MIN_QUALITY = MIN_RENDER_QUALITY;

const ACCENT = {
  track: 'accent-fuchsia-400',
  text: 'text-fuchsia-200',
  border: 'border-fuchsia-500/40',
};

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

interface SliderRowProps {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  display: string;
  onChange: (value: number) => void;
  presets?: { label: string; value: number }[];
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  min,
  max,
  step,
  value,
  display,
  onChange,
  presets,
}) => (
  <div className="flex flex-col gap-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="font-semibold text-slate-200">{label}</span>
      <span className="font-mono text-fuchsia-200 tabular-nums">{display}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      onChange={(event) => onChange(parseFloat(event.target.value))}
      className={`w-full cursor-pointer ${ACCENT.track}`}
    />
    {presets && (
      <div className="flex flex-wrap gap-1">
        {presets.map((preset) => (
          <button
            key={preset.label}
            type="button"
            onClick={() => onChange(preset.value)}
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
              Math.abs(value - preset.value) < step / 2
                ? 'border-fuchsia-400/80 bg-fuchsia-950/80 text-fuchsia-100'
                : 'border-slate-700 bg-slate-950/70 text-slate-400 hover:text-slate-200'
            }`}
          >
            {preset.label}
          </button>
        ))}
      </div>
    )}
  </div>
);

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
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const paletteMenuRef = useRef<HTMLDivElement>(null);

  // Single source of truth for the entire multiverse topology
  const [graph, setGraph] = useState<MultiverseGraph>(() =>
    applyThemeToMultiverseGraph(createInitialGraph('classic-binary'), activeTheme)
  );
  const [activePreset, setActivePreset] = useState<MultiversePresetId | 'custom'>('classic-binary');
  const [skyMetaById, setSkyMetaById] = useState<Record<string, UniverseSkyMeta>>({});

  // Stage 3 Multiverse Workspace & 3D Wireframe Overlay state
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceSelection, setWorkspaceSelection] = useState<WorkspaceSelection>({
    kind: 'universe',
    id: 'A',
  });
  const [showOverlay3d, setShowOverlay3d] = useState(false);

  // Isolated application workspace mode: 'explorer' (default) vs 'catastrophe' (Catastrophe Lab)
  const [appMode, setAppMode] = useState<'explorer' | 'catastrophe'>('explorer');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modeMenuRef = useRef<HTMLDivElement>(null);

  // Isolated Catastrophe Lab state (never mutates Wormhole Explorer graph or camera)
  const [catastrophePreset, setCatastrophePreset] = useState<CatastropheLabPresetId | 'custom'>('cusp-fold');
  const [catastropheGraph, setCatastropheGraph] = useState<MultiverseGraph>(() =>
    createCatastropheLabGraph('cusp-fold')
  );
  const [selectedGeneratorId, setSelectedGeneratorId] = useState<string | null>('gen-1');
  const [orthoScale, setOrthoScale] = useState<number>(4.0);
  const [controlCenter, setControlCenter] = useState<[number, number]>([0, 0]);
  const [controlGridDensity, setControlGridDensity] = useState<number>(1.5);
  const [axisDomains, setAxisDomains] = useState<ControlAxisDomains>(() => ({
    x: { ...CATASTROPHE_PRESETS[0].xAxis },
    y: { ...CATASTROPHE_PRESETS[0].yAxis },
  }));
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

  // Live overlap validation across all universes
  const overlaps = useMemo(() => detectMouthOverlaps(graph), [graph]);

  // Live compiled Stage 4 multiverse camera timeline
  const timeline = useMemo(
    () => buildMultiverseTimeline(keyframes, graph, interpMode),
    [keyframes, graph, interpMode]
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
  const targetGridVersionRef = useRef(0);
  const lastPaintedCellCountRef = useRef(paintedCellCount);
  const lastExcludedPaintedCellCountRef = useRef(excludedPaintedCellCount);

  const catastropheGraphChanged =
    !isSolvingRef.current &&
    !solverSettlingRef.current &&
    catastropheGraph !== catastropheGraphRef.current;

  const themeChanged = activeTheme !== activeThemeRef.current;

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
    graph !== graphRef.current ||
    overlaps !== overlapsRef.current ||
    maxSteps !== stepsRef.current ||
    maxCrossings !== maxCrossingsRef.current ||
    diagnosticMode !== diagnosticModeRef.current ||
    quality !== qualityRef.current ||
    room !== roomRef.current;

  const isoLayerVisibilityChanged = themeChanged || isoLayerVisible !== isoLayerVisibleRef.current;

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
    mathHudOpen !== mathHudOpenRef.current ||
    mathCursorSticky !== mathCursorStickyRef.current ||
    paintedCellCount !== lastPaintedCellCountRef.current ||
    excludedPaintedCellCount !== lastExcludedPaintedCellCountRef.current;

  const mathTelemetryStateChanged =
    mathHudOpen !== mathHudOpenRef.current ||
    mathCursorSticky !== mathCursorStickyRef.current;

  const shouldRedrawForOverlay3d =
    overlay3dChanged &&
    appMode === 'explorer' &&
    (showOverlay3d || showOverlay3dRef.current);

  activeThemeRef.current = activeTheme;
  appModeRef.current = appMode;
  catastropheIsoRef.current = catastropheIso;
  isoLayerVisibleRef.current = isoLayerVisible;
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
  if (isoLayerVisibilityChanged) {
    isoCompositeDirtyRef.current = true;
    telemetryDirtyRef.current = true;
  }
  if (mathTelemetryStateChanged) {
    telemetryDirtyRef.current = true;
  }
  if (overlay3dChanged) {
    overlayDirtyRef.current = true;
  }
  if (overlay2dChanged) {
    particleOverlayDirtyRef.current = true;
  }

  // Apply the active photographic palette to :root CSS custom properties & dark/light class
  useEffect(() => {
    applyPaletteThemeToDocument(activeTheme);
    savePaletteId(activeTheme.id);
  }, [activeTheme]);

  // Close the bottom-left workspace switcher or palette menu when clicking outside or pressing Escape
  useEffect(() => {
    if (!modeMenuOpen && !paletteMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (modeMenuOpen && modeMenuRef.current && !modeMenuRef.current.contains(target)) {
        setModeMenuOpen(false);
      }
      if (paletteMenuOpen && paletteMenuRef.current && !paletteMenuRef.current.contains(target)) {
        setPaletteMenuOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModeMenuOpen(false);
        setPaletteMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [modeMenuOpen, paletteMenuOpen]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: false,
        depth: false,
        stencil: false,
        powerPreference: 'high-performance',
      });
    } catch {
      setShaderError('WebGL is unavailable in this browser.');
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
    renderer.debug.onShaderError = (gl, program) => {
      const log = gl.getProgramInfoLog(program) || 'Wormhole shader failed to link.';
      console.error(log);
      setShaderError(log);
    };
    container.appendChild(renderer.domElement);
    renderer.domElement.className = 'block h-full w-full touch-none select-none';
    renderer.domElement.style.touchAction = 'none';

    let skyVersion = 0;
    let lastPackedMode: 'explorer' | 'catastrophe' | null = null;
    let lastPackedGraph: MultiverseGraph | null = null;
    let lastPackedSkyVersion = -1;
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
      perfMonitorRef.current.markIdleOrPaused();
      setShaderError('WebGL context lost. Waiting for GPU recovery…');
    };
    const onContextRestored = () => {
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
      return {
        universes: current.universes.map((u) => ({
          ...u,
          textureLayer: skyArrayManager.getLayerIndex(u.id),
        })),
        wormholes: current.wormholes,
      };
    };

    let packedGraph = packMultiverseToFloatBuffers(buildRenderGraph());
    lastPackedMode = appModeRef.current;
    lastPackedGraph =
      appModeRef.current === 'catastrophe' ? catastropheGraphRef.current : graphRef.current;
    lastPackedSkyVersion = appModeRef.current === 'catastrophe' ? 0 : skyVersion;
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

    const uniforms = {
      uResolution: { value: new THREE.Vector2(1, 1) },
      uCameraPos: { value: new THREE.Vector3() },
      uCameraQuat: { value: new THREE.Vector4(0, 0, 0, 1) },
      uMaxSteps: { value: DEFAULT_STEPS },
      uMaxCrossings: { value: DEFAULT_MAX_CROSSINGS },
      uDiagnosticMode: { value: 0 },
      uAppMode: { value: 0 },
      uOrthoScale: { value: 4.0 },
      uControlCenter: { value: new THREE.Vector2(0, 0) },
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
      uGridLineOverrides: { value: gridOverrideTex },
      uSkyArray: { value: skyArrayManager.getTexture() },
      uThemePal: { value: createThemePalVecs() },
      uThemeIsDark: { value: activeThemeRef.current.isDark ? 1.0 : 0.0 },
    };

    const extractActiveShapeIds = (g: MultiverseGraph): number[] =>
      normalizeActiveShapeIds(g.wormholes.map((w) => w.shape));

    let activeShapeIds = extractActiveShapeIds(
      appModeRef.current === 'catastrophe' ? catastropheGraphRef.current : graphRef.current
    );

    const getSpecializedMaterial = (
      shapeIds: readonly number[],
      isometricLayers: boolean
    ): THREE.ShaderMaterial => {
      const key = `${isometricLayers ? 'iso' : 'flat'}:${shapeIds.join(',')}`;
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
      uLayerMask: { value: isoLayerVisibilityMask(DEFAULT_ISO_LAYER_VISIBILITY) },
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
    isoScene.add(isoQuad);

    // Optional translucent 3D wireframe placement overlay rendered over the quad
    const overlayScene = new THREE.Scene();
    const overlayGroup = new THREE.Group();
    overlayScene.add(overlayGroup);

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

    const clientToControlWorld = (clientX: number, clientY: number): [number, number] | null => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(rect.width, 1);
      const h = Math.max(rect.height, 1);
      let lx = clientX - rect.left;
      let ly = clientY - rect.top;
      if (catastropheIsoRef.current && appModeRef.current === 'catastrophe') {
        const hit = isometricSourcePixel(lx, ly, w, h, isoLayerVisibleRef.current);
        if (!hit) return null;
        lx = hit.x;
        ly = hit.yTop;
      }
      const scale = orthoScaleRef.current;
      const [cx, cy] = controlCenterRef.current;
      return [
        cx + ((lx - w * 0.5) / (h * 0.5)) * scale,
        cy - ((ly - h * 0.5) / (h * 0.5)) * scale,
      ];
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
      const [cx, cy] = controlCenterRef.current;
      const pxPerUnit = (h * 0.5) / Math.max(scale, 1e-4);

      const gens = catastropheGraphRef.current.wormholes;
      let bestGen: WormholeEdge | null = null;
      let bestScore = Infinity;

      for (let i = 0; i < gens.length; i++) {
        const gen = gens[i];
        const gx = w * 0.5 + (gen.mouthA.position[0] - cx) * pxPerUnit;
        const gy = h * 0.5 - (gen.mouthA.position[1] - cy) * pxPerUnit;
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

    const getTelemetryHexScreenPos = (): [number, number] | null => {
      if (!mathHudOpenRef.current) return null;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      if (appModeRef.current === 'catastrophe') {
        if (catastropheIsoRef.current) return null;
        const scale = Math.max(orthoScaleRef.current, 0.25);
        const [cx, cy] = controlCenterRef.current;
        const pxPerUnit = (h * 0.5) / scale;
        return [
          w * 0.5 + (telemetryWorldRef.current[0] - cx) * pxPerUnit,
          h * 0.5 - (telemetryWorldRef.current[1] - cy) * pxPerUnit,
        ];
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
        if (metricStateRef.current.solverMode === 'metric') {
          setMathTelemetry(
            evalMetricTelemetry(metricStateRef.current, wx, wy, axisDomainsRef.current)
          );
        } else {
          setMathTelemetry(
            evalSdfJacobianTelemetry(
              catastropheGraphRef.current,
              wx,
              wy,
              orthoScaleRef.current,
              axisDomainsRef.current,
              Math.min(stepsRef.current, 96),
              maxCrossingsRef.current
            )
          );
        }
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
      if (isRenderingMovieRef.current || event.button !== 0) return;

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
        // In 3D Explorer when Pinned: record pointer-down so a quick click (non-orbit) repositions the pinned hex
        if (mathHudOpenRef.current && mathCursorStickyRef.current) {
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

      if (isPanningCatastrophe && event.pointerId === panPointerId) {
        if (!panDidMove && Math.hypot(event.clientX - panStartX, event.clientY - panStartY) >= 5) {
          panDidMove = true;
        }
        let dx = 0;
        let dy = 0;
        if (catastropheIsoRef.current && panAnchorWorld) {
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
        if (hoveredGeneratorId !== null) {
          hoveredGeneratorId = null;
          particleOverlayDirtyRef.current = true;
        }
        renderer.domElement.style.cursor = 'grab';
      } else if (isSdfPipeline && catastropheInteractionModeRef.current === 'pan') {
        const hitGen = hitTestGenerator(event.clientX, event.clientY);
        const nextHoverId = hitGen?.id ?? null;
        if (nextHoverId !== hoveredGeneratorId) {
          hoveredGeneratorId = nextHoverId;
          renderer.domElement.style.cursor = nextHoverId ? 'grab' : '';
          particleOverlayDirtyRef.current = true;
        } else if (!nextHoverId && renderer.domElement.style.cursor === 'grab') {
          renderer.domElement.style.cursor = '';
        }
      } else {
        if (hoveredGeneratorId !== null) {
          hoveredGeneratorId = null;
          particleOverlayDirtyRef.current = true;
        }
        if (renderer.domElement.style.cursor === 'grab') {
          renderer.domElement.style.cursor = '';
        }
      }

      const now = performance.now();
      const world = clientToControlWorld(event.clientX, event.clientY);
      if (!world) return;
      const [wx, wy] = world;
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
      if (hoveredHex && !hexDragState) {
        hoveredHex = false;
        renderer.domElement.style.cursor = '';
        particleOverlayDirtyRef.current = true;
      }
      if (brushHoverWorld !== null) {
        brushHoverWorld = null;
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
        if (
          dist < 5 &&
          appModeRef.current !== 'catastrophe' &&
          mathHudOpenRef.current &&
          mathCursorStickyRef.current
        ) {
          const ndc = clientToExplorerNdc(event.clientX, event.clientY);
          if (ndc) {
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

      if (!isPanningCatastrophe || event.pointerId !== panPointerId) return;
      const wasClick = !panDidMove;
      isPanningCatastrophe = false;
      panPointerId = -1;
      if (renderer.domElement.hasPointerCapture(event.pointerId)) {
        renderer.domElement.releasePointerCapture(event.pointerId);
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

      if (
        appModeRef.current !== 'catastrophe' ||
        metricStateRef.current.solverMode === 'metric'
      ) {
        drawTelemetryHexagon(ctx, width, height);
        ctx.restore();
        return;
      }

      const scale = Math.max(orthoScaleRef.current, 0.25);
      const [cx, cy] = controlCenterRef.current;
      const halfW = width * 0.5;
      const halfH = height * 0.5;
      const toPxX = (wx: number) => halfW + ((wx - cx) / scale) * halfH;
      const toPxY = (wy: number) => halfH - ((wy - cy) / scale) * halfH;
      const pxPerUnit = halfH / scale;
      const dom = axisDomainsRef.current;
      const ahStyles = arrowheadStylesRef.current;
      const showCalcBoundary = catastropheLayersRef.current.calcBoundary;
      const showForceVectors = catastropheLayersRef.current.forceVectors;
      const activeForceGraph = catastropheGraphRef.current;
      const targetGridVersion = targetGridVersionRef.current;

      const activeThemeNow = activeThemeRef.current;
      const o2d = activeThemeNow.catastrophe.overlay2d;
      const themeRegimeParticles = o2d.regimeParticles;
      const getThemedRegimeParticle = (universeIdx: number) =>
        themeRegimeParticles[
          ((universeIdx % themeRegimeParticles.length) + themeRegimeParticles.length) %
            themeRegimeParticles.length
        ];

      const staticCacheDirty =
        staticCacheThemeId !== activeThemeNow.id ||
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

          if (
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
              const minWx = cx - halfWorldW - forceCell;
              const maxWx = cx + halfWorldW + forceCell;
              const minWy = cy - scale - forceCell;
              const maxWy = cy + scale + forceCell;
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
                const px = toPxX(wx);
                if (px < -24 || px > width + 24) continue;

                for (let iy = iyStart; iy <= iyEnd; iy++) {
                  const wy = (iy + 0.5) * forceCell;
                  const py = toPxY(wy);
                  if (py < -24 || py > height + 24) continue;

                  const sample = evalCompiledMouths2D(cachedForceMouths, wx, wy);
                  const mag = Math.hypot(sample.ax, sample.ay);
                  if (mag < 0.08) continue;

                  const norm = Math.min(1, mag / (mag + 3.2));
                  const lenPx = 7 + norm * (maxForcePx - 7);
                  const ux = sample.ax / mag;
                  const uy = -sample.ay / mag;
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

            const px = toPxX(cell.x);
            const py = toPxY(cell.y);
            if (px < -28 || px > width + 28 || py < -28 || py > height + 28) continue;

            const tvx = cell.vx;
            const tvy = cell.vy;
            const mag = Math.hypot(tvx, tvy);
            if (mag < 1e-4) continue;

            const ux = tvx / mag;
            const uy = -tvy / mag; // +Y world is -Y canvas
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
        }
      }

      if (staticOverlayCanvas.width > 0 && staticOverlayCanvas.height > 0) {
        ctx.drawImage(staticOverlayCanvas, 0, 0, width, height);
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
          const gx = toPxX(gen.mouthA.position[0]);
          const gy = toPxY(gen.mouthA.position[1]);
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
            ctx.beginPath();
            ctx.moveTo(toPxX(prev.x), toPxY(prev.y));
            ctx.lineTo(toPxX(curr.x), toPxY(curr.y));
            ctx.stroke();
          }
        }

        // Draw crisp glowing particle head
        const hx = toPxX(p.x);
        const hy = toPxY(p.y);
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
        const sx = toPxX(slingshotState.startWorldX);
        const sy = toPxY(slingshotState.startWorldY);
        const ex = toPxX(slingshotState.curWorldX);
        const ey = toPxY(slingshotState.curWorldY);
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

      // 4. Live Brush Cursor Overlay with Falloff Gradient Preview when Brush Field tool is active
      if (catastropheInteractionModeRef.current === 'brush' && brushHoverWorld) {
        const bx = toPxX(brushHoverWorld[0]);
        const by = toPxY(brushHoverWorld[1]);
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

      if (catastropheInteractionModeRef.current === 'probe' && probeWorld && probeSample) {
        const px = toPxX(probeWorld[0]);
        const py = toPxY(probeWorld[1]);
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

      drawTelemetryHexagon(ctx, width, height);
      ctx.restore();
    };

    const applySize = () => {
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
      if (keysDown.size === 0) return false;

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

      let changed = false;

      if (moveDir.lengthSq() > 1e-6) {
        moveDir.normalize().multiplyScalar(moveSpeed);
        viewCamera.position.add(moveDir);
        controls.target.add(moveDir);
        changed = true;
      }

      let yaw = 0;
      if (keysDown.has('q')) yaw += rotateSpeed;
      if (keysDown.has('e')) yaw -= rotateSpeed;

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
      uniforms.uAppMode.value = isCatastrophe ? 1 : 0;
      uniforms.uOrthoScale.value = orthoScaleRef.current;
      uniforms.uControlCenter.value.set(
        controlCenterRef.current[0],
        controlCenterRef.current[1]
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

      if (
        activeSourceGraph !== lastPackedGraph ||
        appModeRef.current !== lastPackedMode ||
        activeSkyVersion !== lastPackedSkyVersion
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
        lastPackedGraph = activeSourceGraph;
        lastPackedMode = appModeRef.current;
        lastPackedSkyVersion = activeSkyVersion;
      }

      const clampedStart = isCatastrophe
        ? 0
        : clamp(roomRef.current, 0, Math.max(0, packedGraph.universeCount - 1));
      uniforms.uStartUniverse.value = clampedStart;
      uniforms.uUniverseCount.value = packedGraph.universeCount;
      uniforms.uMouthCount.value = packedGraph.mouthCount;
      uniforms.uSkyArray.value = skyArrayManager.getTexture();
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
        const gap = ISO_GAP_CSS_PX * renderer.getPixelRatio();
        isoUniforms.uResolution.value.set(width, height);
        isoUniforms.uGap.value = gap;
        isoUniforms.uScale.value = isometricScale(width, height, gap);
        isoUniforms.uLayerMask.value = isoLayerVisibilityMask(isoLayerVisibleRef.current);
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
      if (
        includeOverlay &&
        showOverlay3dRef.current &&
        appModeRef.current === 'explorer'
      ) {
        if (overlayDirtyRef.current) {
          const sel = workspaceSelectionRef.current;
          const g = graphRef.current;
          const safeU = clamp(roomRef.current, 0, Math.max(0, g.universes.length - 1));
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

          syncWormholeOverlayGroup(overlayGroup, {
            graph: g,
            activeUniverseIndex: safeU,
            selectedWormholeId: sel?.kind === 'wormhole' ? sel.id : null,
            selectedEnd: sel?.kind === 'wormhole' ? sel.end : null,
            overlaps: overlapsRef.current,
            cameraPathPolylines,
            keyframeMarkers,
            palette: activeThemeRef.current.wormhole.overlay3d,
          });
          overlayDirtyRef.current = false;
        }
        renderer.render(overlayScene, viewCamera);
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

        // Step lightweight CPU particles & redraw 2D trail overlay independently of shader dirty state
        const list = particlesRef.current;
        let particlesMoved = false;
        if (particlesRunningRef.current && list.length > 0) {
          const prevCount = list.length;
          stepCatastropheParticles(list, catastropheGraphRef.current, {
            dtSeconds: deltaSeconds,
            speedScale: particleSpeedRef.current,
            damping: particleDampingRef.current,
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
            isoUniforms.uLayerMask.value = isoLayerVisibilityMask(isoLayerVisibleRef.current);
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
        const needsStartupProbe = perfMonitorRef.current.needsStartupProbeFrame();
        if (!moved && !kbMoved && !dirtyRef.current && !needsStartupProbe) {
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
      isoTarget.dispose();
      quad.geometry.dispose();
      disposeOverlayGroup(overlayGroup);
      universeDataTex.dispose();
      mouthDataTex.dispose();
      gridOverrideTex.dispose();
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
    setWorkspaceSelection({ kind: 'universe', id: nextGraph.universes[0]?.id ?? 'A' });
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
      nextGraph.universes[0] ? { kind: 'universe', id: nextGraph.universes[0].id } : null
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
    setWorkspaceSelection({ kind: 'universe', id: 'A' });
    setMaxSteps(DEFAULT_STEPS);
    setMaxCrossings(DEFAULT_MAX_CROSSINGS);
    perfMonitorRef.current.reset();
    qualityRef.current = DEFAULT_QUALITY;
    setQuality(DEFAULT_QUALITY);
    roomRef.current = 0;
    setRoom(0);
    overlayDirtyRef.current = true;
    centerDirectRef.current();
  };

  const handleSelectPalette = (paletteId: string) => {
    const nextTheme = getPaletteTheme(paletteId);
    setActivePaletteId(nextTheme.id);
    setPaletteMenuOpen(false);
    setGraph((prev) => applyThemeToMultiverseGraph(prev, nextTheme));
  };

  // Quick sidebar helpers for single-wormhole classic editing
  const singleWormhole = graph.wormholes.length === 1 ? graph.wormholes[0] : null;
  const updateSingleWormhole = (updater: (wh: MultiverseGraph['wormholes'][0]) => MultiverseGraph['wormholes'][0]) => {
    setGraph((prev) => {
      if (prev.wormholes.length !== 1) return prev;
      return { ...prev, wormholes: [updater(prev.wormholes[0])] };
    });
  };

  const updateUniverseField = (universeId: string, patch: Partial<UniverseNode>) => {
    setGraph((prev) => ({
      ...prev,
      universes: prev.universes.map((u) => (u.id === universeId ? { ...u, ...patch } : u)),
    }));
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
  const activeInterpOption =
    INTERPOLATION_OPTIONS.find((opt) => opt.id === interpMode) ?? INTERPOLATION_OPTIONS[1];
  const renderPct =
    renderStatus && renderStatus.total > 0
      ? Math.min(100, Math.round((renderStatus.frame / renderStatus.total) * 100))
      : 0;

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
    setModeMenuOpen(false);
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
    particleOverlayDirtyRef.current = true;
    dirtyRef.current = true;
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

  useEffect(() => {
    if (!explorerJsonSaved) return;
    const timer = window.setTimeout(() => setExplorerJsonSaved(false), 1500);
    return () => window.clearTimeout(timer);
  }, [explorerJsonSaved]);

  const handleDownloadCatastropheJson = () => {
    const json = serializeCatastropheLabScene({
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
    });
    const modeSlug = metricStateRef.current.solverMode === 'metric' ? 'metric' : 'sdf';
    triggerJsonFileDownload(json, `catastrophe-lab-${modeSlug}-scene`);
  };

  const handleDownloadExplorerJson = () => {
    const livePose = captureKeyframeRef.current();
    const skyFileLabels: Record<string, string | null> = {};
    for (const [id, meta] of Object.entries(skyMetaById)) {
      skyFileLabels[id] = meta.fileLabel;
    }
    const json = serializeWormholeExplorerScene({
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
    triggerJsonFileDownload(json, 'wormhole-explorer-scene');
    setExplorerJsonSaved(true);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[var(--theme-canvas)] text-slate-100">
      <div
        ref={containerRef}
        className={`absolute inset-0 z-0 touch-none select-none ${
          isCatastropheMode
            ? catastropheInteractionMode === 'brush' ||
              catastropheInteractionMode === 'fire' ||
              catastropheInteractionMode === 'probe'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
            : ''
        }`}
      />

      {/* 2D Overlay Canvas: Catastrophe Lab layers + Sticky Hexagon Telemetry Reticle */}
      <canvas
        ref={particleCanvasRef}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-[5] h-full w-full ${
          (!catastropheIso && isCatastropheMode) || (!isCatastropheMode && mathHudOpen && !isRenderingMovie)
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
          onToggleUi={toggleUi}
        />
      )}

      {/* Catastrophe Lab Spreadsheet Data Grid (Fold Generators + Control Space) */}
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
        />
      )}

      {/* Left Control Sidebar (Wormhole Explorer — Default Mode) */}
      <div
        className={`absolute left-4 top-4 z-10 flex max-h-[calc(100%-5.5rem)] w-80 max-w-[calc(100%-2rem)] flex-col gap-3 overflow-y-auto rounded-xl border border-fuchsia-500/35 bg-slate-950/92 p-3.5 shadow-2xl transition-all duration-300 ${
          !isCatastropheMode && showControlsOverlay
            ? 'opacity-100 translate-x-0'
            : 'opacity-0 -translate-x-6 pointer-events-none'
        }`}
      >
        <div className="flex items-center justify-between border-b border-fuchsia-500/25 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-fuchsia-100">Wormhole</span>
            <span className="rounded border border-fuchsia-500/40 bg-fuchsia-950/70 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-200 tabular-nums">
              {graph.universes.length}U · {graph.wormholes.length}W
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleDownloadExplorerJson}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                explorerJsonSaved
                  ? 'border-emerald-500/70 bg-emerald-950/70 text-emerald-100'
                  : 'border-slate-700/80 bg-slate-900/80 text-slate-300 hover:border-fuchsia-400/70 hover:text-fuchsia-200'
              }`}
              title="Download complete Wormhole Explorer scene definition as JSON (universes, wormholes, associations, camera pose, keyframes & render settings)"
            >
              {explorerJsonSaved ? (
                <Check className="h-3 w-3 text-emerald-300" />
              ) : (
                <Download className="h-3 w-3 text-fuchsia-300" />
              )}
              <span>{explorerJsonSaved ? 'Saved' : 'JSON'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMathHudOpen((prev) => !prev)}
              className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                mathHudOpen
                  ? 'border-fuchsia-400/70 bg-fuchsia-950/70 text-fuchsia-100'
                  : 'border-slate-700/80 bg-slate-900/80 text-slate-400 hover:bg-slate-800 hover:text-fuchsia-200'
              }`}
              title="Toggle Live Math Telemetry HUD (3D ray Jacobian & governing equations)"
            >
              <Sigma className="h-3 w-3" />
              <span>HUD</span>
            </button>
            <button
              type="button"
              onClick={toggleUi}
              className="flex items-center gap-1 rounded border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800 hover:text-fuchsia-200 transition"
              title="Hide user interface (Press Shift)"
            >
              <EyeOff className="w-3 h-3 text-slate-400" />
              <span>Hide</span>
            </button>
          </div>
        </div>

        {/* Observer Status & Navigation */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 px-2.5 py-2">
          <div className="flex min-w-0 flex-col">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Observer</span>
            <span className="truncate font-mono text-[11px] text-slate-100" title={activeUniverse?.name}>
              {activeUniverse?.name ?? 'Universe A'}
            </span>
          </div>
          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              onClick={() => enterThroatRef.current()}
              disabled={graph.wormholes.length === 0}
              className="rounded border border-fuchsia-400/50 bg-fuchsia-900/50 px-2 py-1 text-[10px] font-semibold text-fuchsia-50 transition hover:bg-fuchsia-800/70 disabled:opacity-40"
            >
              {graph.wormholes.length === 1 ? 'Enter throat' : 'Enter nearest'}
            </button>
            <button
              type="button"
              disabled={graph.universes.length <= 1}
              onClick={() => {
                const count = Math.max(1, graph.universes.length);
                const next = (safeRoomIndex + 1) % count;
                roomRef.current = next;
                setRoom(next);
              }}
              className="rounded border border-fuchsia-500/40 bg-fuchsia-950/50 px-2 py-1 text-[10px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/60 disabled:opacity-40"
            >
              {graph.universes.length > 2 ? 'Next univ' : 'Swap side'}
            </button>
          </div>
        </div>

        {/* Multiverse Topology & Stage 3 Architect Workspace Launcher */}
        <div className="flex flex-col gap-2 rounded-lg border border-fuchsia-500/30 bg-slate-950/80 p-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-200/90">
              Multiverse Topology
            </span>
            <span className="font-mono text-[9px] text-fuchsia-300/80">
              {activePreset === 'custom'
                ? 'Custom'
                : MULTIVERSE_PRESETS.find((p) => p.id === activePreset)?.badge}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {MULTIVERSE_PRESETS.map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => handleSelectPreset(option.id)}
                className={`flex flex-col items-center rounded border px-1.5 py-1 text-center transition ${
                  activePreset === option.id
                    ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                    : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-fuchsia-500/40 hover:text-fuchsia-100'
                }`}
              >
                <span className="text-[10px] font-semibold leading-tight">{option.label}</span>
                <span className="font-mono text-[8px] text-fuchsia-300/80">{option.badge}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[1fr_auto] gap-1.5">
            <button
              type="button"
              onClick={() => setWorkspaceOpen((prev) => !prev)}
              className={`flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                workspaceOpen
                  ? 'border-fuchsia-300 bg-fuchsia-900/90 text-fuchsia-50'
                  : 'border-fuchsia-400/70 bg-gradient-to-r from-fuchsia-950 to-purple-950 text-fuchsia-100 hover:border-fuchsia-300 hover:from-fuchsia-900 hover:to-purple-900'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5 text-fuchsia-300" />
              <span>{workspaceOpen ? 'Hide Architect' : 'Multiverse Architect'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowOverlay3d((prev) => !prev)}
              title="Toggle translucent 3D wireframe cages over wormhole mouths"
              className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[10px] font-semibold transition ${
                showOverlay3d
                  ? 'border-sky-400 bg-sky-950/90 text-sky-100'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
              }`}
            >
              <Box className="h-3.5 w-3.5" />
              <span>3D</span>
            </button>
          </div>

          <div className="flex flex-col gap-1 pt-0.5">
            <div className="flex items-center justify-between">
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Render Mode
              </span>
              {diagnosticMode !== 0 && (
                <span className="font-mono text-[9px] text-amber-300/90">
                  {diagnosticMode === 1 ? 'Phase + |det J|' : 'RGBA Float Map'}
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { mode: 0 as const, label: 'Normal', title: 'Standard sky grid / HDRI render' },
                  {
                    mode: 1 as const,
                    label: 'Diagnostic',
                    title: 'Topological phase regions with caustic fold contours (|det J| → 0)',
                  },
                  {
                    mode: 2 as const,
                    label: 'Raw Data',
                    title: 'Raw RGBA output: R=u, G=v, B=topology, A=foldMetric',
                  },
                ]
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  title={item.title}
                  onClick={() => setDiagnosticMode(item.mode)}
                  className={`rounded border px-1.5 py-1 text-[10px] font-semibold transition ${
                    diagnosticMode === item.mode
                      ? item.mode === 0
                        ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                        : 'border-amber-400 bg-amber-950/80 text-amber-100'
                      : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:border-slate-500 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {diagnosticMode === 1 && (
              <p className="font-mono text-[9px] leading-snug text-slate-400">
                Flat tints = (universe, crossings) · Gold/white = caustic folds (det J = 0)
              </p>
            )}
            {diagnosticMode === 2 && (
              <p className="font-mono text-[9px] leading-snug text-slate-400">
                R: u · G: v · B: uIdx + xings/max (-1 cap) · A: foldMetric
              </p>
            )}
          </div>

          {overlaps.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setWorkspaceOpen(true);
                setWorkspaceSelection({
                  kind: 'wormhole',
                  id: overlaps[0].wormholeAId,
                  end: overlaps[0].endA,
                });
              }}
              className="flex items-center gap-1.5 rounded border border-rose-500/50 bg-rose-950/75 px-2 py-1 text-left text-[10px] font-medium text-rose-100 transition hover:bg-rose-900/80"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              <span className="truncate">
                {overlaps.length} mouth overlap{overlaps.length > 1 ? 's' : ''} — click to fix
              </span>
            </button>
          )}
        </div>

        {/* Stage 4: Multiverse Camera Choreography & Offline Movie Render */}
        <div className="flex flex-col gap-2 rounded-lg border border-fuchsia-500/30 bg-slate-950/80 p-2.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-fuchsia-200">
              <Clapperboard className="h-3.5 w-3.5 text-fuchsia-400" />
              Camera Animation
            </span>
            {keyframes.length > 0 && (
              <button
                type="button"
                onClick={handleClearKeyframes}
                className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900/80 px-1.5 py-0.5 text-[9px] text-slate-400 transition hover:border-slate-700 hover:text-slate-200"
                title="Clear all captured keyframes"
              >
                <Trash2 className="h-2.5 w-2.5" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={handleAddKeyframe}
              className="flex items-center justify-center gap-1.5 rounded border border-fuchsia-500/50 bg-fuchsia-950/55 px-2 py-1.5 text-[11px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-400 hover:bg-fuchsia-900/65"
              title="Capture current camera position, orientation, and active universe as next keyframe"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Add Keyframe</span>
            </button>

            <button
              type="button"
              onClick={handleGenerateAutoTour}
              className="flex items-center justify-center gap-1.5 rounded border border-amber-500/40 bg-amber-950/35 px-2 py-1.5 text-[11px] font-semibold text-amber-100 transition hover:border-amber-400/70 hover:bg-amber-900/50"
              title="Automatically build a collision-free tour visiting every connected universe"
            >
              <Compass className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>Auto Tour</span>
            </button>
          </div>

          {keyframes.length === 0 ? (
            <p className="text-[10px] leading-snug text-slate-400">
              Capture 2+ poses across any universes, or click Auto Tour for an instant multiverse flythrough.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">
              {keyframes.map((kf, idx) => {
                const uIdx = resolveKeyframeUniverseIndex(kf, graph);
                const uNode = graph.universes[uIdx];
                return (
                  <div
                    key={kf.id ?? `kf-${idx}`}
                    className="flex items-center gap-1 rounded border border-slate-800/90 bg-slate-900/65 px-1.5 py-1 text-[10px]"
                  >
                    <button
                      type="button"
                      onClick={() => handleJumpToKeyframe(idx)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left transition hover:text-fuchsia-100"
                      title={`Jump camera to Keyframe #${idx + 1} (${uNode?.name ?? `Universe ${uIdx + 1}`})`}
                    >
                      <span className="font-mono text-[9px] font-semibold text-fuchsia-300 tabular-nums">
                        #{idx + 1}
                      </span>
                      <span
                        className="h-2 w-2 shrink-0 rounded-sm border border-[var(--theme-swatch-border)]"
                        style={{ backgroundColor: uNode?.gridVerticalColor ?? activeTheme.swatches[0] }}
                      />
                      <span className="font-mono text-[9px] font-semibold text-slate-200 shrink-0">
                        {uNode?.id ?? `U${uIdx + 1}`}
                      </span>
                      <span className="truncate font-mono text-[9px] text-slate-400 tabular-nums">
                        {kf.position[0].toFixed(1)},{kf.position[1].toFixed(1)},{kf.position[2].toFixed(1)}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleUpdateKeyframe(idx)}
                      className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-emerald-300"
                      title="Overwrite this keyframe with current camera pose"
                    >
                      <RefreshCw className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveKeyframe(idx, -1)}
                      className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-25"
                      title="Move earlier"
                    >
                      <ArrowUp className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === keyframes.length - 1}
                      onClick={() => handleMoveKeyframe(idx, 1)}
                      className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100 disabled:opacity-25"
                      title="Move later"
                    >
                      <ArrowDown className="h-2.5 w-2.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteKeyframe(idx)}
                      className="rounded p-0.5 text-slate-400 transition hover:bg-slate-800 hover:text-rose-300"
                      title="Delete keyframe"
                    >
                      <Trash2 className="h-2.5 w-2.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {keyframes.length === 1 && (
            <p className="text-[10px] leading-snug text-slate-400">
              Move or cross into another universe and add a second keyframe to build the route.
            </p>
          )}

          {hasReadyTimeline && (
            <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-1.5">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-slate-400 tabular-nums">
                <span>{keyframes.length} poses</span>
                <span aria-hidden="true">·</span>
                <span>
                  {timeline.totalHops} portal {timeline.totalHops === 1 ? 'crossing' : 'crossings'}
                </span>
                {routeChainLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-[9px] text-fuchsia-200">{routeChainLabel}</span>
                  </>
                )}
              </div>

              {timeline.disconnectedSegmentIndices.length > 0 && (
                <div className="flex items-start gap-1.5 rounded border border-amber-500/40 bg-amber-950/50 px-2 py-1 text-[10px] leading-snug text-amber-200">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
                  <span>
                    {timeline.disconnectedSegmentIndices.length} disconnected jump
                    {timeline.disconnectedSegmentIndices.length > 1 ? 's' : ''} (no wormhole bridge — cuts directly).
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
            <div className="flex items-center justify-between text-[10px]">
              <span className="font-semibold text-slate-300">Interpolation</span>
              <span className="font-mono text-[9px] text-fuchsia-300">{activeInterpOption.formula}</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {INTERPOLATION_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setInterpMode(opt.id)}
                  title={opt.description}
                  className={`rounded border px-1.5 py-1 text-[10px] font-semibold transition ${
                    interpMode === opt.id
                      ? 'border-fuchsia-400 bg-fuchsia-950/80 text-fuchsia-100'
                      : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-slate-800/80 pt-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold text-slate-300">Duration (sec)</span>
              <div className="flex items-center rounded border border-slate-700 bg-slate-900/90 px-2 py-1 focus-within:border-fuchsia-400">
                <input
                  type="number"
                  min={0.5}
                  max={60}
                  step={0.5}
                  value={durationInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setDurationInput(raw);
                    const parsed = parseFloat(raw);
                    if (Number.isFinite(parsed) && parsed > 0) {
                      setDurationSec(clamp(parsed, 0.5, 60));
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseFloat(durationInput);
                    const safe = Number.isFinite(parsed) ? clamp(parsed, 0.5, 60) : 6;
                    setDurationSec(safe);
                    setDurationInput(String(safe));
                  }}
                  aria-label="Animation duration in seconds"
                  className="w-full bg-transparent font-mono text-xs text-fuchsia-100 outline-none tabular-nums"
                />
                <span className="font-mono text-[10px] text-slate-500 ml-1">s</span>
              </div>
            </label>

            <div className="flex flex-col gap-1">
              <span className="text-[10px] font-semibold text-slate-300">Format</span>
              <div className="grid grid-cols-2 gap-1 h-full">
                {(['mp4', 'webm'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setMovieFormat(fmt)}
                    className={`rounded border py-1 font-mono text-[10px] font-semibold uppercase transition ${
                      movieFormat === fmt
                        ? 'border-fuchsia-400 bg-fuchsia-950/80 text-fuchsia-100'
                        : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:border-fuchsia-500/40 hover:text-slate-200'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {hasReadyTimeline && (
            <div className="flex flex-col gap-1 border-t border-slate-800/80 pt-2">
              <div className="flex items-center justify-between font-mono text-[10px] text-slate-400 tabular-nums">
                <span>{(animProgress * durationSec).toFixed(2)}s</span>
                <span className="text-fuchsia-300">{Math.round(animProgress * 100)}%</span>
                <span>{durationSec.toFixed(1)}s</span>
              </div>
              <div className="relative flex items-center">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.002}
                  value={animProgress}
                  aria-label="Animation timeline scrubber"
                  onChange={(e) => handleScrub(parseFloat(e.target.value))}
                  className={`w-full cursor-pointer ${ACCENT.track}`}
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-[1fr_auto_1fr] gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={!hasReadyTimeline}
              onClick={handleTogglePlay}
              className="flex items-center justify-center gap-1.5 rounded border border-slate-700 bg-slate-900/90 py-1.5 text-[11px] font-semibold text-slate-100 transition hover:border-fuchsia-400/60 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPlayingAnim ? (
                <>
                  <Pause className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 text-fuchsia-300" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setLoopAnim((prev) => !prev)}
              title={loopAnim ? 'Loop playback enabled' : 'Loop playback disabled'}
              aria-label="Toggle loop playback"
              className={`flex items-center justify-center rounded border px-2 py-1.5 transition ${
                loopAnim
                  ? 'border-fuchsia-400 bg-fuchsia-950/85 text-fuchsia-100'
                  : 'border-slate-700 bg-slate-900/80 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              <Repeat className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              disabled={!hasReadyTimeline}
              onClick={handleRenderMovie}
              className="flex items-center justify-center gap-1.5 rounded border border-fuchsia-400/70 bg-gradient-to-r from-fuchsia-900/80 to-purple-900/80 py-1.5 text-[11px] font-semibold text-fuchsia-50 shadow-sm transition hover:border-fuchsia-300 hover:from-fuchsia-800 hover:to-purple-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5 text-fuchsia-200" />
              <span>Render {movieFormat.toUpperCase()}</span>
            </button>
          </div>

          <p className="text-[9px] leading-snug text-slate-500">
            Renders {Math.max(2, Math.round(durationSec * 30))} frames one-by-one at 30fps directly from the shader — UI & 3D guides excluded. Enable 3D overlay to preview the camera path.
          </p>

          {renderNotice && (
            <div
              className={`rounded border px-2 py-1.5 text-[10px] leading-snug ${
                renderNotice.kind === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/60 text-emerald-200'
                  : 'border-amber-500/40 bg-amber-950/60 text-amber-200'
              }`}
            >
              {renderNotice.text}
            </div>
          )}
        </div>

        {/* Keyboard Flight Quick Reference */}
        <div className="rounded-lg border border-slate-800/80 bg-slate-950/70 p-2.5 text-[10px]">
          <div className="flex items-center justify-between font-semibold text-slate-200 mb-1.5">
            <span className="flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-fuchsia-400" />
              Keyboard Flight & Controls
            </span>
            <span className="font-mono text-[9px] text-fuchsia-300">6-DOF</span>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-1 text-slate-400 leading-tight">
            <div><span className="font-mono font-semibold text-slate-200">W / S</span> forward / back</div>
            <div><span className="font-mono font-semibold text-slate-200">A / D</span> strafe left / right</div>
            <div><span className="font-mono font-semibold text-slate-200">Space / C</span> move up / down</div>
            <div><span className="font-mono font-semibold text-slate-200">Q / E</span> rotate left / right</div>
            <div><span className="font-mono font-semibold text-fuchsia-300">H / Z</span> center level facing</div>
            <div><span className="font-mono font-semibold text-cyan-300">Shift</span> hide / show UI</div>
          </div>
          <div className="mt-1.5 pt-1 border-t border-slate-800/80 text-[9px] text-slate-500">
            Also supports <span className="font-mono text-slate-400">R / F</span> (up/down) and <span className="font-mono text-slate-400">Arrows</span>.
          </div>
        </div>

        {/* Quick Universe Sky Cards (Shows A & B for 2-universe scenes, or Active Universe + link to Architect for 3+) */}
        {quickUniverses.map((u) => {
          const meta = skyMetaById[u.id] ?? { fileLabel: null, isLoading: false, error: null };
          return (
            <UniverseSource
              key={u.id}
              title={u.name}
              detail={
                u.skyMode === 'grid'
                  ? `${u.gridCols}×${u.gridRows} · Rot ${Math.round(u.rotationY)}°`
                  : u.isHdr && u.textureLayer >= 0
                    ? `HDRI · ${u.exposureEv >= 0 ? '+' : ''}${u.exposureEv.toFixed(1)} EV`
                    : `Rot ${Math.round(u.rotationY)}°`
              }
              mode={u.skyMode}
              gridConfig={{
                verticalColor: u.gridVerticalColor,
                horizontalColor: u.gridHorizontalColor,
                cols: u.gridCols,
                rows: u.gridRows,
                rotationY: u.rotationY,
                rotationX: u.rotationX,
              }}
              onGridConfigChange={(updater) => {
                setGraph((prev) => ({
                  ...prev,
                  universes: prev.universes.map((node) => {
                    if (node.id !== u.id) return node;
                    const curr: GridConfig = {
                      verticalColor: node.gridVerticalColor,
                      horizontalColor: node.gridHorizontalColor,
                      cols: node.gridCols,
                      rows: node.gridRows,
                      rotationY: node.rotationY,
                      rotationX: node.rotationX,
                    };
                    const next = typeof updater === 'function' ? updater(curr) : updater;
                    return {
                      ...node,
                      gridVerticalColor: next.verticalColor,
                      gridHorizontalColor: next.horizontalColor,
                      gridCols: next.cols,
                      gridRows: next.rows,
                      rotationY: next.rotationY,
                      rotationX: next.rotationX,
                    };
                  }),
                }));
              }}
              lonOverrides={u.gridLonOverrides}
              latOverrides={u.gridLatOverrides}
              onLonOverridesChange={(next) => updateUniverseField(u.id, { gridLonOverrides: next })}
              onLatOverridesChange={(next) => updateUniverseField(u.id, { gridLatOverrides: next })}
              fileLabel={meta.fileLabel}
              hasTexture={u.textureLayer >= 0}
              isHdr={u.isHdr && u.textureLayer >= 0}
              exposure={u.exposureEv}
              onExposureChange={(ev) => updateUniverseField(u.id, { exposureEv: ev })}
              isLoading={meta.isLoading}
              errorMessage={meta.error}
              onMode={(mode) => updateUniverseField(u.id, { skyMode: mode })}
              onUpload={(file) => uploadUniverseSkyRef.current(u.id, file)}
              onClear={() => clearUniverseSkyRef.current(u.id)}
              gridPresets={activeTheme.wormhole.gridPresets}
            />
          );
        })}

        {graph.universes.length > 2 && (
          <button
            type="button"
            onClick={() => setWorkspaceOpen(true)}
            className="rounded-lg border border-slate-700 bg-slate-900/90 px-2.5 py-1.5 text-[10px] font-semibold text-slate-300 transition hover:border-fuchsia-400/60 hover:text-fuchsia-100"
          >
            Inspect all {graph.universes.length} universes & {graph.wormholes.length} wormholes in Architect →
          </button>
        )}

        {/* Quick Throat Geometry Controls for Single-Wormhole Scenes */}
        {singleWormhole && (
          <div className="flex flex-col gap-2.5 border-t border-fuchsia-500/20 pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-200/90">
                Throat shape
              </span>
              <span className="font-mono text-[9px] text-slate-400">
                {WORMHOLE_SHAPES[singleWormhole.shape]?.category ?? 'Core'} ·{' '}
                {singleWormhole.shape + 1}/{WORMHOLE_SHAPES.length}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous throat shape"
                onClick={() =>
                  updateSingleWormhole((wh) => ({
                    ...wh,
                    shape: ((wh.shape - 1 + WORMHOLE_SHAPES.length) %
                      WORMHOLE_SHAPES.length) as WormholeShapeId,
                  }))
                }
                className="rounded border border-slate-700 bg-slate-900/80 px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:border-fuchsia-500/50 hover:text-fuchsia-100"
              >
                ‹
              </button>
              <select
                aria-label="Throat shape"
                value={singleWormhole.shape}
                onChange={(e) =>
                  updateSingleWormhole((wh) => ({
                    ...wh,
                    shape: Number(e.target.value) as WormholeShapeId,
                  }))
                }
                className="min-w-0 flex-1 rounded border border-fuchsia-400/50 bg-slate-900/90 px-2 py-1 text-[11px] font-semibold text-fuchsia-100 outline-none transition hover:border-fuchsia-400 focus:border-fuchsia-400"
              >
                {WORMHOLE_SHAPE_CATEGORIES.map((category) => (
                  <optgroup key={category} label={category} className="bg-slate-950 text-slate-300">
                    {WORMHOLE_SHAPES.filter((s) => s.category === category).map((option) => (
                      <option
                        key={option.id}
                        value={option.id}
                        className="bg-slate-900 text-slate-100"
                      >
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button
                type="button"
                aria-label="Next throat shape"
                onClick={() =>
                  updateSingleWormhole((wh) => ({
                    ...wh,
                    shape: ((wh.shape + 1) % WORMHOLE_SHAPES.length) as WormholeShapeId,
                  }))
                }
                className="rounded border border-slate-700 bg-slate-900/80 px-2 py-1 text-[11px] font-bold text-slate-300 transition hover:border-fuchsia-500/50 hover:text-fuchsia-100"
              >
                ›
              </button>
            </div>
            <p className="text-[10px] leading-snug text-slate-400">
              {WORMHOLE_SHAPES[singleWormhole.shape]?.title}
            </p>
            <p className="text-[10px] leading-snug text-slate-500">
              Light bends along the surface normal. Crossing the throat preserves vertical orientation across universes without flipping the horizon.
            </p>
            <div className="flex flex-col gap-2 rounded-lg border border-slate-800/80 bg-slate-950/60 p-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-200/90">
                  Shape Dimensions
                </span>
                {(Math.abs(singleWormhole.scale[0] - 1) > 1e-3 ||
                  Math.abs(singleWormhole.scale[1] - 1) > 1e-3 ||
                  Math.abs(singleWormhole.scale[2] - 1) > 1e-3) && (
                  <button
                    type="button"
                    onClick={() =>
                      updateSingleWormhole((wh) => ({ ...wh, scale: [...DEFAULT_SHAPE_SCALE] }))
                    }
                    className="rounded border border-slate-700 bg-slate-900/80 px-1.5 py-0.5 font-mono text-[9px] text-slate-300 transition hover:border-fuchsia-400/60 hover:text-fuchsia-200"
                  >
                    Reset 1:1:1
                  </button>
                )}
              </div>
              {(['Width (X)', 'Height (Y)', 'Length (Z)'] as const).map((label, axis) => (
                <SliderRow
                  key={label}
                  label={label}
                  min={0.25}
                  max={3}
                  step={0.05}
                  value={singleWormhole.scale[axis]}
                  display={`${singleWormhole.scale[axis].toFixed(2)}×`}
                  onChange={(value) =>
                    updateSingleWormhole((wh) => {
                      const next: [number, number, number] = [wh.scale[0], wh.scale[1], wh.scale[2]];
                      next[axis] = value;
                      return { ...wh, scale: next };
                    })
                  }
                  presets={[
                    { label: '0.5×', value: 0.5 },
                    { label: '1×', value: 1 },
                    { label: '2×', value: 2 },
                  ]}
                />
              ))}
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-200/90">
              Throat Placement
            </span>
            {(['Position X', 'Position Y', 'Position Z'] as const).map((label, axis) => (
              <SliderRow
                key={label}
                label={label}
                min={-8}
                max={8}
                step={0.05}
                value={singleWormhole.mouthA.position[axis]}
                display={singleWormhole.mouthA.position[axis].toFixed(2)}
                onChange={(value) =>
                  updateSingleWormhole((wh) => {
                    const nextA: [number, number, number] = [...wh.mouthA.position];
                    const nextB: [number, number, number] = [...wh.mouthB.position];
                    nextA[axis] = value;
                    if (wh.mouthA.universeId !== wh.mouthB.universeId) {
                      nextB[axis] = value;
                    }
                    return {
                      ...wh,
                      mouthA: { ...wh.mouthA, position: nextA },
                      mouthB: { ...wh.mouthB, position: nextB },
                    };
                  })
                }
              />
            ))}
            <SliderRow
              label="Wormhole radius"
              min={0.1}
              max={5}
              step={0.01}
              value={singleWormhole.radius}
              display={singleWormhole.radius.toFixed(2)}
              onChange={(value) => updateSingleWormhole((wh) => ({ ...wh, radius: value }))}
              presets={[
                { label: '0.5', value: 0.5 },
                { label: '1.0', value: 1 },
                { label: '2.5', value: 2.5 },
              ]}
            />
          </div>
        )}

        {/* Raymarcher & Physics */}
        <div className="flex flex-col gap-2.5 border-t border-fuchsia-500/20 pt-2.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-200/90">
            Raymarcher & Physics
          </span>
          {graph.wormholes.length > 0 && (
            <SliderRow
              label={graph.wormholes.length === 1 ? 'Gravity strength' : 'All wormholes gravity'}
              min={0}
              max={2}
              step={0.01}
              value={avgGravity}
              display={avgGravity.toFixed(2)}
              onChange={(value) =>
                setGraph((prev) => ({
                  ...prev,
                  wormholes: prev.wormholes.map((wh) => ({ ...wh, gravityRatio: value })),
                }))
              }
              presets={[
                { label: '0', value: 0 },
                { label: '0.5', value: 0.5 },
                { label: '1.2', value: 1.2 },
              ]}
            />
          )}
          <SliderRow
            label="Max steps"
            min={20}
            max={150}
            step={1}
            value={maxSteps}
            display={String(Math.round(maxSteps))}
            onChange={(value) => setMaxSteps(Math.round(value))}
            presets={[
              { label: '40', value: 40 },
              { label: '80', value: 80 },
              { label: '140', value: 140 },
            ]}
          />
          <SliderRow
            label="Max portal bounces"
            min={1}
            max={16}
            step={1}
            value={maxCrossings}
            display={String(Math.round(maxCrossings))}
            onChange={(value) => setMaxCrossings(Math.round(value))}
            presets={[
              { label: '2', value: 2 },
              { label: '6', value: 6 },
              { label: '12', value: 12 },
            ]}
          />
        </div>

        <div className="flex flex-col gap-1 border-t border-fuchsia-500/20 pt-2.5">
          <SliderRow
            label="Render scale"
            min={MIN_QUALITY}
            max={1}
            step={0.05}
            value={quality}
            display={`${Math.round(quality * 100)}%`}
            onChange={(nextQuality) => {
              perfMonitorRef.current.setManualOverride(nextQuality > MIN_QUALITY + 1e-3);
              setQuality(nextQuality);
            }}
          />
          <p className="text-[10px] leading-snug text-slate-500">
            Resolution cap for the ray integrator (automatically drops to 35% if frame rate falls below ~3 fps). Pixel ratio is limited to 1.5 and tapers down at low scale.
          </p>
        </div>

        <button
          type="button"
          onClick={() => centerDirectRef.current()}
          className="flex items-center justify-center gap-2 rounded-lg border border-fuchsia-400/80 bg-gradient-to-r from-fuchsia-950/90 via-purple-950/90 to-fuchsia-950/90 py-2 px-2.5 text-xs font-semibold text-fuchsia-100 shadow-md transition hover:border-fuchsia-300 hover:from-fuchsia-900 hover:to-purple-900 active:scale-[0.98]"
          title="Center at exact height and horizontal position directly facing the wormhole (Hotkey: H or Z)"
        >
          <Crosshair className="w-3.5 h-3.5 text-fuchsia-300" />
          <span>Center Level on Wormhole</span>
          <kbd className="ml-auto rounded bg-fuchsia-950/90 border border-fuchsia-600/50 px-1 font-mono text-[9px] text-fuchsia-300">
            H
          </kbd>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => frameRef.current()}
            className="rounded border border-fuchsia-500/40 bg-fuchsia-950/40 py-1.5 text-[11px] font-semibold text-fuchsia-100 transition hover:bg-fuchsia-900/50"
          >
            Frame throat
          </button>
          <button
            type="button"
            onClick={resetAll}
            className="rounded border border-slate-700 bg-slate-900/80 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-800"
          >
            Reset
          </button>
        </div>

        <p className="font-mono text-[10px] leading-relaxed text-slate-500 tabular-nums">
          {singleWormhole ? (
            <>
              uMouth ({singleWormhole.mouthA.position[0].toFixed(2)},{' '}
              {singleWormhole.mouthA.position[1].toFixed(2)},{' '}
              {singleWormhole.mouthA.position[2].toFixed(2)}, {singleWormhole.radius.toFixed(2)})
              <br />
              shape {(WORMHOLE_SHAPES[singleWormhole.shape]?.label ?? 'sphere').toLowerCase()} (
              {singleWormhole.scale[0].toFixed(2)}×{singleWormhole.scale[1].toFixed(2)}×
              {singleWormhole.scale[2].toFixed(2)}) · g {singleWormhole.gravityRatio.toFixed(2)} · steps{' '}
              {Math.round(maxSteps)} · bounces {Math.round(maxCrossings)}
            </>
          ) : (
            <>
              multiverse {graph.universes.length}U · {graph.wormholes.length}W · active{' '}
              {activeUniverse?.name ?? '—'}
              <br />
              steps {Math.round(maxSteps)} · bounces {Math.round(maxCrossings)}
            </>
          )}
        </p>
      </div>

      {/* Stage 3 Multiverse Architect Workspace Drawer (Explorer only) */}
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
        showOverlay3d={showOverlay3d}
        onToggleOverlay3d={() => setShowOverlay3d((prev) => !prev)}
        skyMetaById={skyMetaById}
        onUploadUniverseSky={(id, file) => uploadUniverseSkyRef.current(id, file)}
        onClearUniverseSky={(id) => clearUniverseSkyRef.current(id)}
        onDeleteUniverseCleanup={(id) => clearUniverseSkyRef.current(id)}
        keyframes={keyframes}
        onImportGraph={handleImportGraph}
        activeTheme={activeTheme}
      />

      {!isUiVisible && !isRenderingMovie && (
        <button
          type="button"
          onClick={toggleUi}
          className="absolute top-4 right-4 z-40 flex items-center gap-2 rounded-full border border-fuchsia-500/50 bg-slate-950/92 px-3.5 py-1.5 text-xs font-semibold text-fuchsia-200 shadow-2xl transition hover:bg-slate-900 hover:border-fuchsia-400 hover:scale-105 active:scale-95"
          title="Restore user interface (or press Shift)"
        >
          <Eye className="w-3.5 h-3.5 text-fuchsia-400" />
          <span>Show UI</span>
          <kbd className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono text-[10px] text-fuchsia-300 border border-slate-700">
            Shift
          </kbd>
        </button>
      )}

      {/* Offline Movie Render Progress HUD */}
      {renderStatus?.active && (
        <div className="absolute right-4 top-4 z-40 flex w-72 flex-col gap-2 rounded-xl border border-fuchsia-400/60 bg-slate-950/95 p-3 shadow-2xl">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-fuchsia-200">
              <Clapperboard className="h-3.5 w-3.5 text-fuchsia-400" />
              Rendering {renderStatus.format.toUpperCase()}
            </span>
            <span className="font-mono text-xs font-semibold text-fuchsia-100 tabular-nums">
              {renderPct}%
            </span>
          </div>

          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-fuchsia-500 to-purple-400 transition-[width] duration-100"
              style={{ width: `${renderPct}%` }}
            />
          </div>

          <div className="flex items-center justify-between font-mono text-[10px] text-slate-300 tabular-nums">
            <span>
              Frame {renderStatus.frame} / {renderStatus.total}
            </span>
            {renderStatus.width > 0 && (
              <span className="text-slate-400">
                {renderStatus.width}×{renderStatus.height}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[9px] text-slate-400">Clean shader pass · UI excluded</span>
            <button
              type="button"
              onClick={handleCancelRender}
              className="flex items-center gap-1 rounded border border-red-500/50 bg-red-950/70 px-2 py-1 text-[10px] font-semibold text-red-200 transition hover:bg-red-900/80"
            >
              <Square className="h-2.5 w-2.5 fill-current" />
              <span>Cancel</span>
            </button>
          </div>
        </div>
      )}

      {/* Bottom Universe Swatch & Telemetry Legend (Wormhole Explorer only) */}
      <div
        className={`pointer-events-none absolute bottom-4 left-1/2 z-10 hidden max-w-[calc(100%-6rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-fuchsia-500/25 bg-slate-950/90 px-4 py-1.5 text-[11px] text-slate-300 shadow-xl transition-all duration-300 sm:flex ${
          !isCatastropheMode && showControlsOverlay && !workspaceOpen
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-6'
        }`}
      >
        {graph.universes.slice(0, 6).map((u, idx) => (
          <span
            key={u.id}
            className={`inline-flex items-center gap-1.5 ${
              idx === safeRoomIndex ? 'font-semibold text-[var(--theme-text-strong)]' : 'text-slate-400'
            }`}
          >
            <span
              className="h-2 w-2 rounded-full border border-[var(--theme-swatch-border)] shadow-sm"
              style={{ backgroundColor: u.gridVerticalColor }}
            />
            <span
              className="h-2 w-2 rounded-full border border-[var(--theme-swatch-border)] shadow-sm"
              style={{ backgroundColor: u.gridHorizontalColor }}
            />
            {u.id}
          </span>
        ))}
        {graph.universes.length > 6 && (
          <span className="font-mono text-[10px] text-slate-400">
            +{graph.universes.length - 6}
          </span>
        )}
        <span className="text-slate-400">
          <span className="font-mono text-fuchsia-200">WASD</span> move ·{' '}
          <span className="font-mono text-fuchsia-200">Space/C</span> up/down ·{' '}
          <span className="font-mono text-fuchsia-200">Q/E</span> turn ·{' '}
          <span className="font-mono text-fuchsia-200">H</span> center ·{' '}
          <span className="font-mono text-fuchsia-200">Shift</span> UI
        </span>
        <span className="font-mono text-slate-400 tabular-nums">
          cam {hud.x.toFixed(1)}, {hud.y.toFixed(1)}, {hud.z.toFixed(1)} · Δ {clearance.toFixed(2)}
        </span>
      </div>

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
      {isCatastropheMode && catastropheIso && (
        <div
          aria-label="Isometric plane labels"
          className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
        >
          {ISO_LAYERS.map((layer, layerIndex) => {
            const { width: vw, height: vh } = catastropheViewportSize;
            const { cornerX, cornerY } = isometricLayerAnchor(layerIndex, vw, vh);
            const roomOnRight = vw - cornerX;
            const tuckRight = roomOnRight < 224;
            const leaderLen = tuckRight ? 10 : 18;
            const labelLeft = tuckRight ? Math.max(16, vw - 228) : cornerX + leaderLen + 4;
            const clampedY = Math.max(18, Math.min(vh - 18, cornerY));
            const isVisible = isoLayerVisible[layerIndex] !== false;
            const layerColor = activeTheme.catastrophe.isoRimHex[layerIndex] ?? layer.color;
            return (
              <React.Fragment key={layer.id}>
                {/* Corner registration dot + horizontal leader line touching the actual sheet */}
                <svg
                  className="absolute inset-0 h-full w-full overflow-visible"
                  aria-hidden="true"
                >
                  <line
                    x1={cornerX}
                    y1={clampedY}
                    x2={tuckRight ? labelLeft - 2 : cornerX + leaderLen}
                    y2={clampedY}
                    stroke={layerColor}
                    strokeOpacity={isVisible ? 0.78 : 0.28}
                    strokeWidth={isVisible ? 1.15 : 1}
                    strokeDasharray={isVisible ? undefined : '3 3'}
                  />
                  <circle
                    cx={cornerX}
                    cy={clampedY}
                    r={2.5}
                    fill={isVisible ? layerColor : 'none'}
                    stroke={layerColor}
                    strokeOpacity={isVisible ? 1 : 0.45}
                    strokeWidth={isVisible ? 0 : 1.1}
                  />
                </svg>

                {/* Interactive inline toggle anchored directly beside this plane */}
                <button
                  type="button"
                  aria-pressed={isVisible}
                  aria-label={`${isVisible ? 'Hide' : 'Show'} ${layer.label} layer`}
                  title={`${isVisible ? 'Click to hide' : 'Click to show'} "${layer.label}" · Double-click to solo`}
                  onPointerDown={(e) => e.stopPropagation()}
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
                        ? 'border-slate-700/85 bg-[var(--theme-panel)]/92 backdrop-blur-[2px] hover:border-slate-500'
                        : 'border-slate-800/80 bg-[var(--theme-panel)]/82 hover:border-slate-600 hover:bg-[var(--theme-panel)]/94'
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

      {/* Obscure CAD-Style Workspace & Palette Switcher (Bottom-Left Corner) */}
      {!isRenderingMovie && (
        <div className="absolute bottom-4 left-4 z-30 flex items-end gap-2">
        <div ref={modeMenuRef} className="relative">
          {modeMenuOpen && (
            <div
              role="menu"
              aria-label="Workspace Mode"
              className="absolute bottom-full left-0 mb-2 w-60 rounded border border-slate-700/90 bg-[var(--theme-panel)]/96 p-1 text-slate-200 shadow-2xl"
            >
              <div className="border-b border-slate-800/90 px-2 py-1 font-mono text-[9px] uppercase tracking-widest text-slate-500">
                Workspace Mode
              </div>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={!isCatastropheMode}
                onClick={() => handleSwitchAppMode('explorer')}
                className={`mt-1 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition ${
                  !isCatastropheMode
                    ? 'bg-slate-800/90 text-slate-100'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span>Wormhole Explorer</span>
                  <span className="font-mono text-[9px] text-slate-400">
                    {!isCatastropheMode ? 'ACTIVE' : '3D'}
                  </span>
                </div>
                <span className="text-[9px] text-slate-500">
                  Perspective camera &amp; spherical sky-grid lensing
                </span>
              </button>

              <button
                type="button"
                role="menuitemradio"
                aria-checked={isCatastropheMode}
                onClick={() => handleSwitchAppMode('catastrophe')}
                className={`mt-0.5 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left transition ${
                  isCatastropheMode
                    ? 'bg-cyan-950/70 text-cyan-100'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center justify-between text-[11px] font-medium">
                  <span>Catastrophe Lab</span>
                  <span className="font-mono text-[9px] text-cyan-400">
                    {isCatastropheMode ? 'ACTIVE' : '2D'}
                  </span>
                </div>
                <span className="text-[9px] text-slate-500">
                  Orthographic manifold folding &amp; bifurcation folds
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setPaletteMenuOpen(false);
              setModeMenuOpen((prev) => !prev);
            }}
            aria-haspopup="menu"
            aria-expanded={modeMenuOpen}
            aria-label="Switch workspace mode"
            title={
              isCatastropheMode
                ? 'Workspace: Catastrophe Lab (click to switch)'
                : 'Workspace: Wormhole Explorer (click to switch)'
            }
            className={`flex h-8 w-8 items-center justify-center rounded border bg-[var(--theme-panel)]/88 font-mono transition ${
              modeMenuOpen
                ? 'border-cyan-500/70 text-cyan-200 opacity-100'
                : isCatastropheMode
                  ? 'border-cyan-500/40 text-cyan-300/80 opacity-80 hover:border-cyan-400/80 hover:text-cyan-100 hover:opacity-100'
                  : 'border-slate-700/70 text-slate-400 opacity-60 hover:border-slate-500 hover:text-slate-100 hover:opacity-100'
            }`}
          >
            <svg
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <path d="M2.5 11.5L8 14L13.5 11.5M2.5 8L8 10.5L13.5 8M8 2L13.5 4.5L8 7L2.5 4.5L8 2Z" />
            </svg>
          </button>
        </div>

        {/* Photographic Color Palette Switcher (Skins UI + Wormhole Explorer + Catastrophe Lab) */}
        <div ref={paletteMenuRef} className="relative">
          {paletteMenuOpen && (
            <div
              role="menu"
              aria-label="Color Palette"
              className="absolute bottom-full left-0 mb-2 flex max-h-[min(28rem,calc(100vh-6rem))] w-72 flex-col overflow-hidden rounded-lg border border-slate-700/90 bg-[var(--theme-panel)]/97 text-slate-200 shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between border-b border-slate-800/90 px-2.5 py-1.5">
                <span className="font-mono text-[9px] font-semibold uppercase tracking-widest text-slate-400">
                  Color Palette
                </span>
                <span className="flex items-center gap-1 font-mono text-[9px] text-slate-400">
                  {activeTheme.isDark ? (
                    <Moon className="h-2.5 w-2.5 text-cyan-400" />
                  ) : (
                    <Sun className="h-2.5 w-2.5 text-amber-400" />
                  )}
                  <span>{activeTheme.isDark ? 'Dark' : 'Light'}</span>
                </span>
              </div>
              <div className="flex flex-col gap-0.5 overflow-y-auto p-1">
                {PHOTOGRAPHIC_PALETTES.map((pal) => {
                  const isSelected = pal.id === activeTheme.id;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isSelected}
                      onClick={() => handleSelectPalette(pal.id)}
                      className={`flex w-full flex-col gap-1 rounded px-2 py-1.5 text-left transition ${
                        isSelected
                          ? 'border border-cyan-500/60 bg-cyan-950/55 text-slate-100'
                          : 'border border-transparent text-slate-300 hover:bg-slate-900/80 hover:text-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11px] font-medium">
                          {isSelected ? (
                            <Check className="h-3 w-3 shrink-0 text-cyan-400" />
                          ) : (
                            <span className="h-3 w-3 shrink-0" />
                          )}
                          <span>{pal.name}</span>
                        </span>
                        <span className="flex items-center gap-1 font-mono text-[8.5px] uppercase tracking-wider text-slate-400">
                          {pal.isDark ? (
                            <Moon className="h-2.5 w-2.5 opacity-75" />
                          ) : (
                            <Sun className="h-2.5 w-2.5 text-amber-400" />
                          )}
                          <span>{pal.isDark ? 'Dark' : 'Light'}</span>
                        </span>
                      </div>
                      <div className="flex flex-col overflow-hidden rounded-sm border border-[var(--theme-swatch-border)]">
                        <div className="flex h-2 w-full">
                          {pal.hues.map((hex, i) => (
                            <span
                              key={`fg-${i}`}
                              className="h-full flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div className="flex h-1 w-full opacity-90">
                          {pal.backgroundHues.map((hex, i) => (
                            <span
                              key={`bg-${i}`}
                              className="h-full flex-1"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setModeMenuOpen(false);
              setPaletteMenuOpen((prev) => !prev);
            }}
            aria-haspopup="menu"
            aria-expanded={paletteMenuOpen}
            aria-label={`Color palette: ${activeTheme.name}`}
            title={`Color Palette: ${activeTheme.name} (${activeTheme.isDark ? 'Dark' : 'Light'})`}
            className={`flex h-8 items-center gap-1.5 rounded border bg-[var(--theme-panel)]/88 px-2 font-mono text-[10px] backdrop-blur-sm transition ${
              paletteMenuOpen
                ? 'border-cyan-500/75 text-cyan-200 opacity-100'
                : 'border-slate-700/75 text-slate-300 opacity-80 hover:border-slate-500 hover:text-slate-100 hover:opacity-100'
            }`}
          >
            <Palette className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="hidden max-w-[5.5rem] truncate sm:inline">{activeTheme.name}</span>
            <span className="flex h-2.5 w-8 overflow-hidden rounded-sm border border-[var(--theme-swatch-border)]">
              {[0, 2, 5, 7].map((slot) => (
                <span
                  key={slot}
                  className="h-full flex-1"
                  style={{ backgroundColor: activeTheme.swatches[slot] }}
                />
              ))}
            </span>
          </button>
        </div>

        {isCatastropheMode && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Isometric layers"
              aria-pressed={catastropheIso}
              title="Lift each sheet onto its own plane, about one centimeter apart"
              onClick={() => {
                catastropheIsoRef.current = !catastropheIsoRef.current;
                setCatastropheIso(catastropheIsoRef.current);
                dirtyRef.current = true;
              }}
              className={`flex h-8 w-8 items-center justify-center rounded border bg-[var(--theme-panel)]/88 backdrop-blur-sm transition-all ${
                catastropheIso
                  ? 'border-cyan-400/80 text-cyan-100 opacity-100'
                  : 'border-slate-700/70 text-slate-400 opacity-70 hover:border-slate-500 hover:text-slate-100 hover:opacity-100'
              }`}
            >
              <svg
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.2"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path d="M3 11.5 L8 14 L13 11.5 L8 9 Z" />
                <path d="M3 8 L8 10.5 L13 8 L8 5.5 Z" />
                <path d="M3 4.5 L8 7 L13 4.5 L8 2 Z" />
              </svg>
            </button>
            {catastropheIso && (
              <div
                aria-label="Isometric layer visibility controls"
                className="flex h-8 items-center gap-1.5 rounded border border-slate-700/80 bg-[var(--theme-panel)]/90 px-2 font-mono text-[10px] text-slate-300 backdrop-blur-sm"
              >
                <span className="tabular-nums text-cyan-200/90">
                  {isoLayerVisible.filter(Boolean).length}/{ISO_LAYERS.length}
                </span>
                <span className="text-slate-700">|</span>
                <button
                  type="button"
                  disabled={isoLayerVisible.every(Boolean)}
                  onClick={() => {
                    const next = ISO_LAYERS.map(() => true);
                    isoLayerVisibleRef.current = next;
                    setIsoLayerVisible(next);
                    isoCompositeDirtyRef.current = true;
                  }}
                  className="text-slate-300 transition hover:text-cyan-200 disabled:cursor-default disabled:text-slate-600"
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
                  className="text-slate-400 transition hover:text-slate-100 disabled:cursor-default disabled:text-slate-600"
                >
                  None
                </button>
              </div>
            )}
          </div>
        )}
        </div>
      )}

      {shaderError && (
        <div className="absolute bottom-16 right-4 z-20 max-w-sm rounded-lg border border-red-500/50 bg-red-950/90 p-3 text-[11px] text-red-100">
          {shaderError}
        </div>
      )}
    </div>
  );
};

interface UniverseSourceProps {
  title: string;
  detail: string;
  mode: UniverseSkyMode;
  gridConfig: GridConfig;
  onGridConfigChange: React.Dispatch<React.SetStateAction<GridConfig>>;
  lonOverrides?: GridLineColorOverrides;
  latOverrides?: GridLineColorOverrides;
  onLonOverridesChange: (next: GridLineColorOverrides | undefined) => void;
  onLatOverridesChange: (next: GridLineColorOverrides | undefined) => void;
  fileLabel: string | null;
  hasTexture?: boolean;
  isHdr: boolean;
  exposure: number;
  onExposureChange: (ev: number) => void;
  isLoading: boolean;
  errorMessage: string | null;
  onMode: (mode: UniverseSkyMode) => void;
  onUpload: (file: File) => void;
  onClear: () => void;
  gridPresets?: readonly { v: string; h: string; name: string }[];
}

const PALETTES = [
  { v: '#ff0000', h: '#0000ff', name: 'Red/Blue' },
  { v: '#00ffff', h: '#ff00ff', name: 'Cyan/Magenta' },
  { v: '#00ff66', h: '#006622', name: 'Emerald' },
  { v: '#ffaa00', h: '#ff3300', name: 'Solar' },
  { v: '#b026ff', h: '#4d0099', name: 'Violet' },
  { v: '#ffffff', h: '#555555', name: 'Mono' },
];

const UniverseSource: React.FC<UniverseSourceProps> = ({
  title,
  detail,
  mode,
  gridConfig,
  onGridConfigChange,
  lonOverrides,
  latOverrides,
  onLonOverridesChange,
  onLatOverridesChange,
  fileLabel,
  hasTexture = false,
  isHdr,
  exposure,
  onExposureChange,
  isLoading,
  errorMessage,
  onMode,
  onUpload,
  onClear,
  gridPresets,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
  <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
    <div className="mb-1.5 flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-bold text-slate-100">{title}</span>
        <div className="flex items-center gap-1">
          <span
            className="h-2 w-2 rounded-full border border-[var(--theme-swatch-border)] shadow-sm"
            style={{ backgroundColor: gridConfig.verticalColor }}
            title={`Longitude: ${gridConfig.verticalColor}`}
          />
          <span
            className="h-2 w-2 rounded-full border border-[var(--theme-swatch-border)] shadow-sm"
            style={{ backgroundColor: gridConfig.horizontalColor }}
            title={`Latitude: ${gridConfig.horizontalColor}`}
          />
        </div>
        {isHdr && fileLabel && (
          <span className="rounded border border-amber-400/50 bg-amber-950/70 px-1 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-amber-200">
            HDRI
          </span>
        )}
      </div>
      <span className="font-mono text-[10px] text-slate-400 tabular-nums">{detail}</span>
    </div>

    <div className="grid grid-cols-2 gap-1 mb-2">
      <button
        type="button"
        onClick={() => onMode('grid')}
        className={`rounded border py-1 text-[10px] font-semibold transition ${
          mode === 'grid'
            ? 'border-fuchsia-400/70 bg-fuchsia-950/70 text-fuchsia-100'
            : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
        }`}
      >
        Grid Pattern
      </button>
      <button
        type="button"
        onClick={() => {
          onMode('texture');
          if (!fileLabel && !hasTexture && !isLoading) {
            fileInputRef.current?.click();
          }
        }}
        className={`rounded border py-1 text-[10px] font-semibold transition ${
          mode === 'texture'
            ? 'border-fuchsia-400/70 bg-fuchsia-950/70 text-fuchsia-100'
            : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:text-slate-200'
        }`}
      >
        Image / HDRI
      </button>
    </div>

    {mode === 'texture' && isHdr && fileLabel && (
      <div className="mb-2 flex flex-col gap-1.5 rounded-md border border-amber-500/30 bg-amber-950/20 p-2">
        <div className="flex items-center justify-between text-[10px]">
          <span className="font-semibold text-amber-100">HDRI Exposure</span>
          <span className="font-mono text-amber-200 tabular-nums">
            {exposure >= 0 ? `+${exposure.toFixed(1)}` : exposure.toFixed(1)} EV
          </span>
        </div>
        <input
          type="range"
          min={-4}
          max={4}
          step={0.1}
          value={exposure}
          aria-label={`${title} HDRI exposure`}
          onChange={(e) => onExposureChange(parseFloat(e.target.value))}
          className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-amber-400"
        />
        <div className="flex items-center justify-between gap-1">
          <span className="text-[9px] text-slate-500">ACES Filmic</span>
          <div className="flex items-center gap-1">
            {[-2, -1, 0, 1, 2].map((ev) => (
              <button
                key={ev}
                type="button"
                onClick={() => onExposureChange(ev)}
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition ${
                  Math.abs(exposure - ev) < 0.05
                    ? 'border-amber-400/80 bg-amber-950/80 text-amber-100'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {ev > 0 ? `+${ev}` : `${ev}`}
              </button>
            ))}
          </div>
        </div>
      </div>
    )}

    {mode === 'grid' && (
      <div className="flex flex-col gap-2 rounded-md border border-slate-800/80 bg-slate-900/40 p-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Grid Colors</span>
          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/90 px-2 py-1 cursor-pointer hover:border-slate-700 transition">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="relative h-4 w-4 shrink-0 rounded border border-[var(--theme-swatch-border)] overflow-hidden shadow-sm">
                  <div className="h-full w-full" style={{ backgroundColor: gridConfig.verticalColor }} />
                  <input
                    type="color"
                    value={gridConfig.verticalColor}
                    onChange={(e) =>
                      onGridConfigChange((prev) => ({ ...prev, verticalColor: e.target.value }))
                    }
                    className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                  />
                </div>
                <span className="text-[10px] text-slate-300 truncate">Longitude</span>
              </div>
              <span className="font-mono text-[9px] uppercase text-fuchsia-300 ml-1">
                {gridConfig.verticalColor}
              </span>
            </label>

            <label className="flex items-center justify-between rounded border border-slate-800 bg-slate-950/90 px-2 py-1 cursor-pointer hover:border-slate-700 transition">
              <div className="flex items-center gap-1.5 min-w-0">
                <div className="relative h-4 w-4 shrink-0 rounded border border-[var(--theme-swatch-border)] overflow-hidden shadow-sm">
                  <div className="h-full w-full" style={{ backgroundColor: gridConfig.horizontalColor }} />
                  <input
                    type="color"
                    value={gridConfig.horizontalColor}
                    onChange={(e) =>
                      onGridConfigChange((prev) => ({ ...prev, horizontalColor: e.target.value }))
                    }
                    className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                  />
                </div>
                <span className="text-[10px] text-slate-300 truncate">Latitude</span>
              </div>
              <span className="font-mono text-[9px] uppercase text-fuchsia-300 ml-1">
                {gridConfig.horizontalColor}
              </span>
            </label>
          </div>

          <div className="flex items-center gap-1 flex-wrap pt-0.5">
            <span className="text-[9px] text-slate-500 mr-0.5">Palettes:</span>
            {(gridPresets ?? PALETTES).map((pal, idx) => (
              <button
                key={idx}
                type="button"
                title={pal.name}
                onClick={() =>
                  onGridConfigChange((prev) => ({
                    ...prev,
                    verticalColor: pal.v,
                    horizontalColor: pal.h,
                  }))
                }
                className="flex h-3.5 w-6 overflow-hidden rounded border border-slate-700/80 hover:scale-110 transition shadow-sm"
              >
                <div className="h-full w-1/2" style={{ backgroundColor: pal.v }} />
                <div className="h-full w-1/2" style={{ backgroundColor: pal.h }} />
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-slate-800/80 pt-1.5">
          <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Grid Density</span>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-300 font-medium">Longitude lines</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onGridConfigChange((prev) => ({
                      ...prev,
                      cols: Math.max(4, prev.cols - 2),
                    }))
                  }
                  className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
                >
                  -
                </button>
                <span className="font-mono text-fuchsia-200 w-6 text-center tabular-nums">{gridConfig.cols}</span>
                <button
                  type="button"
                  onClick={() =>
                    onGridConfigChange((prev) => ({
                      ...prev,
                      cols: Math.min(72, prev.cols + 2),
                    }))
                  }
                  className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
                >
                  +
                </button>
              </div>
            </div>
            <input
              type="range"
              min={4}
              max={72}
              step={2}
              value={gridConfig.cols}
              onChange={(e) => {
                const val = Number(e.target.value);
                onGridConfigChange((prev) => ({ ...prev, cols: val }));
              }}
              className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-fuchsia-400"
            />
          </div>

          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-slate-300 font-medium">Latitude lines</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    onGridConfigChange((prev) => ({
                      ...prev,
                      rows: Math.max(2, prev.rows - 1),
                    }))
                  }
                  className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
                >
                  -
                </button>
                <span className="font-mono text-fuchsia-200 w-6 text-center tabular-nums">{gridConfig.rows}</span>
                <button
                  type="button"
                  onClick={() =>
                    onGridConfigChange((prev) => ({
                      ...prev,
                      rows: Math.min(36, prev.rows + 1),
                    }))
                  }
                  className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
                >
                  +
                </button>
              </div>
            </div>
            <input
              type="range"
              min={2}
              max={36}
              step={1}
              value={gridConfig.rows}
              onChange={(e) => {
                const val = Number(e.target.value);
                onGridConfigChange((prev) => ({ ...prev, rows: val }));
              }}
              className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-fuchsia-400"
            />
          </div>

          <div className="flex items-center gap-1 pt-0.5">
            <span className="text-[9px] text-slate-500 mr-0.5">Presets:</span>
            {[
              { label: '8×4', c: 8, r: 4 },
              { label: '18×9', c: 18, r: 9 },
              { label: '36×18', c: 36, r: 18 },
              { label: '64×32', c: 64, r: 32 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  onGridConfigChange((prev) => ({
                    ...prev,
                    cols: p.c,
                    rows: p.r,
                  }))
                }
                className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition ${
                  gridConfig.cols === p.c && gridConfig.rows === p.r
                    ? 'border-fuchsia-400 bg-fuchsia-950 text-fuchsia-100'
                    : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <GridLineOverridesEditor
          cols={gridConfig.cols}
          rows={gridConfig.rows}
          lonOverrides={lonOverrides}
          latOverrides={latOverrides}
          onChangeLonOverrides={onLonOverridesChange}
          onChangeLatOverrides={onLatOverridesChange}
        />
      </div>
    )}

    <div className="flex flex-col gap-1.5 rounded-md border border-slate-800/80 bg-slate-900/50 p-2 mt-2">
      <div className="flex items-center justify-between">
        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-300">
          Image / Sky Rotation
        </span>
        <button
          type="button"
          onClick={() =>
            onGridConfigChange((prev) => ({
              ...prev,
              rotationY: 0,
              rotationX: 0,
            }))
          }
          className="rounded border border-fuchsia-500/40 bg-fuchsia-950/60 px-1.5 py-0.5 font-mono text-[9px] text-fuchsia-200 hover:bg-fuchsia-900/60 transition"
          title="Align image center directly with the wormhole (0° yaw, 0° pitch)"
        >
          Center on Wormhole
        </button>
      </div>

      <div className="flex flex-col gap-0.5">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-medium">Horizontal Yaw (Pan)</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => {
                  let next = prev.rotationY - 5;
                  if (next < -180) next += 360;
                  return { ...prev, rotationY: next };
                })
              }
              className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
              title="Rotate 5° left"
            >
              -
            </button>
            <span className="font-mono text-fuchsia-200 w-12 text-center text-[10px] tabular-nums">
              {gridConfig.rotationY > 0 ? `+${Math.round(gridConfig.rotationY)}°` : `${Math.round(gridConfig.rotationY)}°`}
            </span>
            <button
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => {
                  let next = prev.rotationY + 5;
                  if (next > 180) next -= 360;
                  return { ...prev, rotationY: next };
                })
              }
              className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
              title="Rotate 5° right"
            >
              +
            </button>
          </div>
        </div>
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={gridConfig.rotationY}
          onChange={(e) => {
            const val = Number(e.target.value);
            onGridConfigChange((prev) => ({ ...prev, rotationY: val }));
          }}
          className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-fuchsia-400"
        />
        <div className="flex items-center justify-between gap-1 pt-0.5">
          <span className="text-[9px] text-slate-500">Presets:</span>
          {[
            { label: 'Center (0°)', deg: 0 },
            { label: 'Left (-90°)', deg: -90 },
            { label: 'Right (+90°)', deg: 90 },
            { label: 'Back (180°)', deg: 180 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => ({
                  ...prev,
                  rotationY: p.deg,
                }))
              }
              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition ${
                Math.round(gridConfig.rotationY) === p.deg
                  ? 'border-fuchsia-400 bg-fuchsia-950 text-fuchsia-100'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-0.5 pt-1 border-t border-slate-800/80">
        <div className="flex items-center justify-between text-[10px]">
          <span className="text-slate-300 font-medium">Vertical Pitch (Tilt)</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => {
                  let next = prev.rotationX - 5;
                  if (next < -180) next += 360;
                  return { ...prev, rotationX: next };
                })
              }
              className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
              title="Tilt 5° down"
            >
              -
            </button>
            <span className="font-mono text-fuchsia-200 w-12 text-center text-[10px] tabular-nums">
              {gridConfig.rotationX > 0 ? `+${Math.round(gridConfig.rotationX)}°` : `${Math.round(gridConfig.rotationX)}°`}
            </span>
            <button
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => {
                  let next = prev.rotationX + 5;
                  if (next > 180) next -= 360;
                  return { ...prev, rotationX: next };
                })
              }
              className="h-4 w-4 rounded bg-slate-800 text-[10px] text-slate-300 hover:bg-slate-700 flex items-center justify-center font-bold"
              title="Tilt 5° up"
            >
              +
            </button>
          </div>
        </div>
        <input
          type="range"
          min={-180}
          max={180}
          step={1}
          value={gridConfig.rotationX}
          onChange={(e) => {
            const val = Number(e.target.value);
            onGridConfigChange((prev) => ({ ...prev, rotationX: val }));
          }}
          className="h-1 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-fuchsia-400"
        />
        <div className="flex items-center justify-between gap-1 pt-0.5">
          <span className="text-[9px] text-slate-500">Presets:</span>
          {[
            { label: 'Level (0°)', deg: 0 },
            { label: 'Down (-90°)', deg: -90 },
            { label: 'Up (+90°)', deg: 90 },
            { label: 'Flip (180°)', deg: 180 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                onGridConfigChange((prev) => ({
                  ...prev,
                  rotationX: p.deg,
                }))
              }
              className={`rounded border px-1.5 py-0.5 font-mono text-[9px] transition ${
                Math.round(gridConfig.rotationX) === p.deg
                  ? 'border-fuchsia-400 bg-fuchsia-950 text-fuchsia-100'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>

    <div className="mt-2 flex items-center gap-1.5">
      <label className="cursor-pointer whitespace-nowrap rounded border border-fuchsia-500/40 bg-fuchsia-950/40 px-2 py-1 text-[10px] font-semibold text-fuchsia-100 transition hover:border-fuchsia-400/70 hover:bg-fuchsia-900/50">
        {isLoading ? 'Loading…' : 'Upload Image / HDRI'}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,.hdr,.exr,.pic,.rgbe"
          className="hidden"
          disabled={isLoading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onUpload(file);
            e.target.value = '';
          }}
        />
      </label>
      <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500" title={fileLabel ?? undefined}>
        {isLoading
          ? 'Decoding sky map…'
          : (fileLabel ?? (mode === 'texture' ? '.hdr, .exr, or image' : 'Procedural lat/long'))}
      </span>
      {fileLabel && !isLoading && (
        <button type="button" onClick={onClear} className="text-[10px] text-slate-400 hover:text-slate-200">
          Clear
        </button>
      )}
    </div>
    {errorMessage && (
      <p className="mt-1.5 rounded border border-red-500/40 bg-red-950/50 px-2 py-1 text-[10px] leading-snug text-red-200">
        {errorMessage}
      </p>
    )}
  </div>
  );
};
