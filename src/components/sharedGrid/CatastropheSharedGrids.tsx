import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatColorValue,
  parseColorInput,
} from '../../../packages/grid-core/index.js';
import type {
  CellPatch,
  ChangeEvent,
  ColorValue,
  ColumnDef,
} from '../../../packages/grid-core/types/index.js';
import {
  WORMHOLE_SHAPES,
  type WormholeShapeId,
} from '../../utils/wormholeSdf';
import {
  getCachedPolyhedronIndex,
  isPolyhedronShape,
  loadPolyhedronIndex,
  subscribePolyhedronLibrary,
} from '../../utils/polyhedra/polyhedronLibrary.ts';
import type { PolyhedronIndex } from '../../utils/polyhedra/polyhedronTypes.ts';
import { ShapeBrowserModal } from '../polyhedra/ShapeBrowserModal';
import {
  eulerDegFromQuaternion,
  MOUTH_FIELD_TYPES,
  quaternionFromEulerDeg,
  type MouthFieldType,
  type MultiverseGraph,
  type WormholeEdge,
} from '../../utils/wormholeMultiverse';
import {
  DEFAULT_CALIBRATION_SPAN,
  realToSim,
  screenToSim,
  simToReal,
  simToScreen,
  type ControlAxisDomains,
  type ControlViewportMetrics,
} from '../../utils/catastropheDomain';
import {
  eigenvaluesMat3,
  evalCompiledMatrix3x3Numeric,
  formatEigenvaluesMat3,
  type CompiledMatrix3x3,
  type EquationBandMode,
  type MathParameterDef,
  type Matrix3x3Exprs,
  type PlacedMatrixEquation,
} from '../../utils/catastropheEquations';
import {
  DEFAULT_OPERATOR_GLYPH,
  formatLeadingOpsSummary,
} from '../../utils/mathGraphCore/leadingOperators';
import type {
  CompiledGraphExpr,
  GraphExpression,
} from '../../utils/mathGraphCore/graphCore';
import { formatGraphExpressionAssumedType } from '../../utils/catastropheSpreadsheet';
import type { CatastropheParticle } from '../../utils/catastropheParticles';
import { SharedGrid, type SharedGridHandle } from './SharedGrid';

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function hexToColorValue(hex: string): ColorValue {
  const parsed = parseColorInput(hex);
  if (parsed.ok && parsed.value) return parsed.value;
  return { kind: 'rgba', r: 34, g: 211, b: 238, a: 1 };
}

function colorValueToHex(val: unknown, fallback: string): string {
  if (val && typeof val === 'object' && 'kind' in (val as Record<string, unknown>)) {
    const formatted = formatColorValue(val as ColorValue);
    if (formatted.startsWith('#')) return formatted.slice(0, 7);
  }
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}/.test(val)) {
    return val.slice(0, 7);
  }
  return fallback;
}

// ============================================================================
// TAB 5: PARAMETERS (Phase 3 Pilot)
// ============================================================================

export interface ParametersSharedGridProps {
  mathParameters: readonly MathParameterDef[];
  onChangeMathParameter: (name: string, patch: Partial<MathParameterDef>) => void;
}

export const ParametersSharedGrid: React.FC<ParametersSharedGridProps> = ({
  mathParameters,
  onChangeMathParameter,
}) => {
  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'index', label: '#', group: 'Parameter', type: 'readonly', width: 42, align: 'center' },
      { key: 'name', label: 'Symbol', group: 'Parameter', type: 'readonly', width: 100 },
      {
        key: 'value',
        label: 'Value (Scrub)',
        group: 'Parameter',
        type: 'number',
        width: 120,
        options: { decimals: 3, step: 0.05 },
      },
      {
        key: 'min',
        label: 'Min',
        group: 'Slider Range',
        type: 'number',
        width: 90,
        options: { decimals: 2, step: 0.1 },
      },
      {
        key: 'max',
        label: 'Max',
        group: 'Slider Range',
        type: 'number',
        width: 90,
        options: { decimals: 2, step: 0.1 },
      },
      {
        key: 'step',
        label: 'Step',
        group: 'Slider Range',
        type: 'number',
        width: 85,
        options: { decimals: 3, min: 0.001, max: 2, step: 0.01 },
      },
      {
        key: 'animated',
        label: 'Play',
        group: 'Animation',
        type: 'boolean',
        width: 80,
        align: 'center',
        options: { trueLabel: 'Play', falseLabel: 'Pause' },
      },
      {
        key: 'speed',
        label: 'Speed',
        group: 'Animation',
        type: 'number',
        width: 85,
        options: { decimals: 2, min: 0.05, max: 4, step: 0.05 },
      },
      {
        key: 'reset',
        label: 'Reset',
        group: 'Animation',
        type: 'action',
        width: 72,
        align: 'center',
        options: { label: 'Zero' },
      },
    ],
    []
  );

  const rows = useMemo(
    () =>
      mathParameters.map((p, idx) => ({
        id: p.name,
        index: String(idx + 1),
        name: p.name,
        value: p.value,
        min: p.min,
        max: p.max,
        step: p.step,
        animated: p.animated,
        speed: p.speed,
        reset: 'Zero',
      })),
    [mathParameters]
  );

  const handleChange = (ev: ChangeEvent) => {
    if (ev.phase === 'cancel') return;
    for (const item of ev.changes) {
      const name = item.rowKey;
      const param = mathParameters.find((p) => p.name === name);
      if (!param) continue;
      if (item.columnKey === 'value' && typeof item.value === 'number') {
        onChangeMathParameter(name, { value: item.value });
      } else if (item.columnKey === 'min' && typeof item.value === 'number') {
        onChangeMathParameter(name, { min: item.value });
      } else if (item.columnKey === 'max' && typeof item.value === 'number') {
        onChangeMathParameter(name, { max: item.value });
      } else if (item.columnKey === 'step' && typeof item.value === 'number') {
        onChangeMathParameter(name, { step: clamp(item.value, 0.001, 2) });
      } else if (item.columnKey === 'animated' && typeof item.value === 'boolean') {
        onChangeMathParameter(name, { animated: item.value });
      } else if (item.columnKey === 'speed' && typeof item.value === 'number') {
        onChangeMathParameter(name, { speed: clamp(item.value, 0.05, 4) });
      }
    }
  };

  return (
    <SharedGrid
      ariaLabel="Shared Math Parameters Data Grid"
      columns={columns}
      rows={rows}
      onChange={handleChange}
      onAction={({ rowKey, columnKey }) => {
        if (columnKey === 'reset') {
          onChangeMathParameter(rowKey, { value: 0, animated: false });
        }
      }}
    />
  );
};

// ============================================================================
// TAB 1: GENERATORS
// ============================================================================

export interface GeneratorsSharedGridProps {
  graph: MultiverseGraph;
  axisDomains: ControlAxisDomains;
  viewport: ControlViewportMetrics;
  xColTitle: string;
  yColTitle: string;
  onSelectGenerator: (id: string | null) => void;
  onUpdateGenerator: (id: string, updater: (gen: WormholeEdge) => WormholeEdge) => void;
  onUpdateGeneratorPosition: (id: string, nextX: number, nextY: number, nextZ?: number) => void;
  onDuplicateGenerator: (gen: WormholeEdge) => void;
  onDeleteGenerator: (id: string) => void;
}

export const GeneratorsSharedGrid: React.FC<GeneratorsSharedGridProps> = ({
  graph,
  axisDomains,
  viewport,
  xColTitle,
  yColTitle,
  onSelectGenerator,
  onUpdateGenerator,
  onUpdateGeneratorPosition,
  onDuplicateGenerator,
  onDeleteGenerator,
}) => {
  const [polyIndex, setPolyIndex] = useState<PolyhedronIndex | null>(
    getCachedPolyhedronIndex()
  );
  const [pickerTarget, setPickerTarget] = useState<{
    genId: string;
    shapeId: number;
  } | null>(null);

  useEffect(() => {
    const unsub = subscribePolyhedronLibrary(() =>
      setPolyIndex(getCachedPolyhedronIndex())
    );
    if (graph.wormholes.some((w) => isPolyhedronShape(w.shape))) {
      void loadPolyhedronIndex().then(setPolyIndex);
    }
    return unsub;
  }, [graph.wormholes]);

  const regimeChoices = useMemo(
    () =>
      graph.universes.map((u) => ({
        value: u.id,
        label: u.id,
      })),
    [graph.universes]
  );

  const fieldTypeChoices = useMemo(
    () =>
      MOUTH_FIELD_TYPES.map((opt) => ({
        value: opt.id,
        label: opt.shortLabel,
      })),
    []
  );

  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'index', label: '#', group: 'Generator', type: 'readonly', width: 38, align: 'center' },
      { key: 'name', label: 'Name', group: 'Generator', type: 'text', width: 136, options: { maxLength: 32 } },
      {
        key: 'fieldType',
        label: 'Field Type',
        group: 'Generator',
        type: 'enum',
        width: 102,
        options: { choices: fieldTypeChoices },
      },
      {
        key: 'shape',
        label: 'SDF Shape',
        group: 'Generator',
        type: 'picker',
        width: 132,
        openPicker: ({ row, value }) => {
          setPickerTarget({ genId: String(row.id), shapeId: Number(value) });
        },
      },
      {
        key: 'screenX',
        label: 'Screen X',
        group: 'Screen Coords (px)',
        type: 'number',
        width: 82,
        options: { decimals: 1, step: 2 },
      },
      {
        key: 'screenY',
        label: 'Screen Y',
        group: 'Screen Coords (px)',
        type: 'number',
        width: 82,
        options: { decimals: 1, step: 2 },
      },
      {
        key: 'adjX',
        label: `Adj X · ${xColTitle}`,
        group: 'Adjusted Coords (Domain)',
        type: 'number',
        width: 102,
        options: { decimals: axisDomains.x.decimals, step: 0.1 },
      },
      {
        key: 'adjY',
        label: `Adj Y · ${yColTitle}`,
        group: 'Adjusted Coords (Domain)',
        type: 'number',
        width: 102,
        options: { decimals: axisDomains.y.decimals, step: 0.1 },
      },
      {
        key: 'simX',
        label: 'Sim X',
        group: 'Sim Coords',
        type: 'number',
        width: 76,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'simY',
        label: 'Sim Y',
        group: 'Sim Coords',
        type: 'number',
        width: 76,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'simZ',
        label: 'Sim Z',
        group: 'Sim Coords',
        type: 'number',
        width: 74,
        options: { decimals: 3, min: -4, max: 4, step: 0.05 },
      },
      {
        key: 'strength',
        label: 'Strength',
        group: 'Field & Geometry',
        type: 'number',
        width: 80,
        options: { decimals: 2, min: -6, max: 6, step: 0.05 },
      },
      {
        key: 'radius',
        label: 'Radius',
        group: 'Field & Geometry',
        type: 'number',
        width: 76,
        options: { decimals: 2, min: 0.15, max: 4, step: 0.05 },
      },
      {
        key: 'scaleX',
        label: 'Scale X',
        group: 'Field & Geometry',
        type: 'number',
        width: 72,
        options: { decimals: 2, min: 0.3, max: 2.4, step: 0.05 },
      },
      {
        key: 'scaleY',
        label: 'Scale Y',
        group: 'Field & Geometry',
        type: 'number',
        width: 72,
        options: { decimals: 2, min: 0.3, max: 2.4, step: 0.05 },
      },
      {
        key: 'scaleZ',
        label: 'Scale Z',
        group: 'Field & Geometry',
        type: 'number',
        width: 72,
        options: { decimals: 2, min: 0.3, max: 2.4, step: 0.05 },
      },
      {
        key: 'roll',
        label: 'Roll',
        group: 'Orientation (°)',
        type: 'number',
        width: 68,
        options: { decimals: 0, integer: true, min: -180, max: 180, step: 5 },
      },
      {
        key: 'yaw',
        label: 'Yaw',
        group: 'Orientation (°)',
        type: 'number',
        width: 68,
        options: { decimals: 0, integer: true, min: -180, max: 180, step: 5 },
      },
      {
        key: 'pitch',
        label: 'Pitch',
        group: 'Orientation (°)',
        type: 'number',
        width: 68,
        options: { decimals: 0, integer: true, min: -180, max: 180, step: 5 },
      },
      {
        key: 'targetRegime',
        label: 'Target',
        group: 'Regime',
        type: 'enum',
        width: 78,
        options: { choices: regimeChoices },
      },
      {
        key: 'duplicate',
        label: 'Dup',
        group: 'Regime',
        type: 'action',
        width: 56,
        align: 'center',
        options: { label: 'Copy' },
      },
      {
        key: 'delete',
        label: 'Del',
        group: 'Regime',
        type: 'action',
        width: 56,
        align: 'center',
        options: { label: 'Del' },
      },
    ],
    [fieldTypeChoices, regimeChoices, xColTitle, yColTitle, axisDomains.x.decimals, axisDomains.y.decimals]
  );

  const rows = useMemo(
    () =>
      graph.wormholes.map((gen, idx) => {
        const [simX, simY, simZ] = gen.mouthA.position;
        const [screenX, screenY] = simToScreen(simX, simY, viewport);
        const adjX = simToReal(simX, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        const adjY = simToReal(simY, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
        const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(gen.mouthA.quaternion);
        return {
          id: gen.id,
          index: String(idx + 1),
          name: gen.name,
          fieldType: gen.fieldType ?? 0,
          shape: String(gen.shape),
          screenX,
          screenY,
          adjX,
          adjY,
          simX,
          simY,
          simZ,
          strength: gen.gravityRatio,
          radius: gen.radius,
          scaleX: gen.scale[0],
          scaleY: gen.scale[1],
          scaleZ: gen.scale[2],
          roll: Math.round(rollDeg),
          yaw: Math.round(yawDeg),
          pitch: Math.round(pitchDeg),
          targetRegime: gen.mouthB.universeId,
          duplicate: 'Copy',
          delete: 'Del',
        };
      }),
    [graph.wormholes, viewport, axisDomains]
  );

  const resolvePickerLabel = (id: string) => {
    const numId = Number(id);
    if (isPolyhedronShape(numId)) {
      const poly = polyIndex?.models.find((m) => m.shapeId === numId);
      return poly ? poly.name : `Poly #${numId}`;
    }
    return WORMHOLE_SHAPES[numId]?.label ?? `Shape ${id}`;
  };

  const handleChange = (ev: ChangeEvent) => {
    if (ev.phase === 'cancel') return;
    for (const item of ev.changes) {
      const gen = graph.wormholes.find((w) => w.id === item.rowKey);
      if (!gen) continue;
      const [simX, simY, simZ] = gen.mouthA.position;
      const [screenX, screenY] = simToScreen(simX, simY, viewport);
      const [yawDeg, pitchDeg, rollDeg] = eulerDegFromQuaternion(gen.mouthA.quaternion);
      const k = item.columnKey;
      const v = item.value;

      if (k === 'name' && typeof v === 'string') {
        onUpdateGenerator(gen.id, (g) => ({ ...g, name: v }));
      } else if (k === 'fieldType' && typeof v === 'number') {
        onUpdateGenerator(gen.id, (g) => ({ ...g, fieldType: v as MouthFieldType }));
      } else if (k === 'screenX' && typeof v === 'number') {
        const [nextSimX] = screenToSim(v, screenY, viewport);
        onUpdateGeneratorPosition(gen.id, nextSimX, simY);
      } else if (k === 'screenY' && typeof v === 'number') {
        const [, nextSimY] = screenToSim(screenX, v, viewport);
        onUpdateGeneratorPosition(gen.id, simX, nextSimY);
      } else if (k === 'adjX' && typeof v === 'number') {
        const nextSimX = realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.x);
        onUpdateGeneratorPosition(gen.id, nextSimX, simY);
      } else if (k === 'adjY' && typeof v === 'number') {
        const nextSimY = realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.y);
        onUpdateGeneratorPosition(gen.id, simX, nextSimY);
      } else if (k === 'simX' && typeof v === 'number') {
        onUpdateGeneratorPosition(gen.id, v, simY, simZ);
      } else if (k === 'simY' && typeof v === 'number') {
        onUpdateGeneratorPosition(gen.id, simX, v, simZ);
      } else if (k === 'simZ' && typeof v === 'number') {
        onUpdateGeneratorPosition(gen.id, simX, simY, v);
      } else if (k === 'strength' && typeof v === 'number') {
        onUpdateGenerator(gen.id, (g) => ({ ...g, gravityRatio: clamp(v, -6, 6) }));
      } else if (k === 'radius' && typeof v === 'number') {
        onUpdateGenerator(gen.id, (g) => ({ ...g, radius: clamp(v, 0.15, 4) }));
      } else if ((k === 'scaleX' || k === 'scaleY' || k === 'scaleZ') && typeof v === 'number') {
        const axisIdx = k === 'scaleX' ? 0 : k === 'scaleY' ? 1 : 2;
        onUpdateGenerator(gen.id, (g) => {
          const nextScale: [number, number, number] = [...g.scale];
          nextScale[axisIdx] = clamp(v, 0.3, 2.4);
          return { ...g, scale: nextScale };
        });
      } else if ((k === 'roll' || k === 'yaw' || k === 'pitch') && typeof v === 'number') {
        const nextYaw = k === 'yaw' ? v : yawDeg;
        const nextPitch = k === 'pitch' ? v : pitchDeg;
        const nextRoll = k === 'roll' ? v : rollDeg;
        const q = quaternionFromEulerDeg(nextYaw, nextPitch, nextRoll);
        onUpdateGenerator(gen.id, (g) => ({
          ...g,
          mouthA: { ...g.mouthA, quaternion: q },
          mouthB: { ...g.mouthB, quaternion: [...q] },
        }));
      } else if (k === 'targetRegime' && typeof v === 'string') {
        onUpdateGenerator(gen.id, (g) => ({
          ...g,
          mouthB: { ...g.mouthB, universeId: v },
        }));
      }
    }
  };

  return (
    <>
      <SharedGrid
        ariaLabel="Fold Generators Data Grid"
        columns={columns}
        rows={rows}
        resolvePickerLabel={resolvePickerLabel}
        onChange={handleChange}
        onSelectionChange={({ active }) => {
          const gen = graph.wormholes[active.row];
          if (gen) onSelectGenerator(gen.id);
        }}
        onAction={({ rowKey, columnKey }) => {
          const gen = graph.wormholes.find((w) => w.id === rowKey);
          if (!gen) return;
          if (columnKey === 'duplicate') onDuplicateGenerator(gen);
          else if (columnKey === 'delete') onDeleteGenerator(gen.id);
        }}
      />
      <ShapeBrowserModal
        open={pickerTarget !== null}
        selectedShapeId={pickerTarget?.shapeId ?? 0}
        onSelectShape={(shapeId: WormholeShapeId) => {
          if (pickerTarget) {
            onUpdateGenerator(pickerTarget.genId, (g) => ({ ...g, shape: shapeId }));
          }
          setPickerTarget(null);
        }}
        onClose={() => setPickerTarget(null)}
      />
    </>
  );
};

// ============================================================================
// TAB 2: GRAPH EXPRESSIONS
// ============================================================================

export interface GraphsSharedGridProps {
  graphExpressions: readonly GraphExpression[];
  compiledGraphExpressions: ReadonlyMap<string, CompiledGraphExpr>;
  axisDomains: ControlAxisDomains;
  xColTitle: string;
  yColTitle: string;
  onSelectGraphExpression: (id: string | null) => void;
  onUpdateGraphExpression: (id: string, patch: Partial<GraphExpression>) => void;
  onDuplicateGraphExpression: (id: string) => void;
  onDeleteGraphExpression: (id: string) => void;
}

export const GraphsSharedGrid: React.FC<GraphsSharedGridProps> = ({
  graphExpressions,
  compiledGraphExpressions,
  axisDomains,
  xColTitle,
  yColTitle,
  onSelectGraphExpression,
  onUpdateGraphExpression,
  onDuplicateGraphExpression,
  onDeleteGraphExpression,
}) => {
  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'index', label: '#', group: 'Graph Expression', type: 'readonly', width: 38, align: 'center' },
      { key: 'op', label: 'Op', group: 'Graph Expression', type: 'readonly', width: 108 },
      { key: 'source', label: 'Equation', group: 'Graph Expression', type: 'text', width: 248 },
      { key: 'assumedType', label: 'Assumed Type', group: 'Graph Expression', type: 'readonly', width: 120 },
      {
        key: 'visible',
        label: 'Vis',
        group: 'Graph Expression',
        type: 'boolean',
        width: 58,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      { key: 'color', label: 'Color', group: 'Graph Expression', type: 'color', width: 102 },
      {
        key: 'originX',
        label: 'Origin X',
        group: 'Origin (Sim)',
        type: 'number',
        width: 80,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'originY',
        label: 'Origin Y',
        group: 'Origin (Sim)',
        type: 'number',
        width: 80,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'adjX',
        label: `Adj X · ${xColTitle}`,
        group: 'Adjusted Origin (Domain)',
        type: 'number',
        width: 104,
        options: { decimals: axisDomains.x.decimals, step: 0.1 },
      },
      {
        key: 'adjY',
        label: `Adj Y · ${yColTitle}`,
        group: 'Adjusted Origin (Domain)',
        type: 'number',
        width: 104,
        options: { decimals: axisDomains.y.decimals, step: 0.1 },
      },
      { key: 'tMin', label: 't min', group: 'Range & Sampling', type: 'text', width: 78, nullable: true },
      { key: 'tMax', label: 't max', group: 'Range & Sampling', type: 'text', width: 78, nullable: true },
      {
        key: 'steps',
        label: 'Steps',
        group: 'Range & Sampling',
        type: 'number',
        width: 72,
        nullable: true,
        options: { integer: true, min: 8, max: 2000, step: 16 },
      },
      {
        key: 'showKeyPoints',
        label: 'Key Pts',
        group: 'Range & Sampling',
        type: 'boolean',
        width: 68,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      { key: 'status', label: 'Symbols / Status', group: 'Analysis', type: 'readonly', width: 140 },
      {
        key: 'duplicate',
        label: 'Dup',
        group: 'Analysis',
        type: 'action',
        width: 56,
        align: 'center',
        options: { label: 'Copy' },
      },
      {
        key: 'delete',
        label: 'Del',
        group: 'Analysis',
        type: 'action',
        width: 56,
        align: 'center',
        options: { label: 'Del' },
      },
    ],
    [xColTitle, yColTitle, axisDomains.x.decimals, axisDomains.y.decimals]
  );

  const rows = useMemo(
    () =>
      graphExpressions.map((expr, idx) => {
        const compiled = compiledGraphExpressions.get(expr.id);
        const isDef = compiled?.kind === 'definition';
        const ox = expr.origin?.[0] ?? 0;
        const oy = expr.origin?.[1] ?? 0;
        const opSummary =
          !isDef && expr.leadingOps && expr.leadingOps.length > 0
            ? formatLeadingOpsSummary(expr.leadingOps)
            : DEFAULT_OPERATOR_GLYPH;
        return {
          id: expr.id,
          index: String(idx + 1),
          op: opSummary,
          source: expr.source,
          assumedType: formatGraphExpressionAssumedType(compiled, expr.source),
          visible: expr.visible,
          color: hexToColorValue(expr.color),
          originX: ox,
          originY: oy,
          adjX: simToReal(ox, DEFAULT_CALIBRATION_SPAN, axisDomains.x),
          adjY: simToReal(oy, DEFAULT_CALIBRATION_SPAN, axisDomains.y),
          tMin: expr.tMin ?? '',
          tMax: expr.tMax ?? '',
          steps: expr.steps ?? null,
          showKeyPoints: expr.showKeyPoints !== false,
          status: compiled?.error
            ? `ERR: ${compiled.error}`
            : compiled?.symbols.length
              ? compiled.symbols.join(', ')
              : 'OK',
          duplicate: 'Copy',
          delete: 'Del',
        };
      }),
    [graphExpressions, compiledGraphExpressions, axisDomains]
  );

  const handleChange = (ev: ChangeEvent) => {
    if (ev.phase === 'cancel') return;
    for (const item of ev.changes) {
      const expr = graphExpressions.find((e) => e.id === item.rowKey);
      if (!expr) continue;
      const ox = expr.origin?.[0] ?? 0;
      const oy = expr.origin?.[1] ?? 0;
      const k = item.columnKey;
      const v = item.value;

      if (k === 'source' && typeof v === 'string') {
        onUpdateGraphExpression(expr.id, { source: v });
      } else if (k === 'visible' && typeof v === 'boolean') {
        onUpdateGraphExpression(expr.id, { visible: v });
      } else if (k === 'color') {
        onUpdateGraphExpression(expr.id, { color: colorValueToHex(v, expr.color) });
      } else if (k === 'originX' && typeof v === 'number') {
        onUpdateGraphExpression(expr.id, { origin: [clamp(v, -14, 14), oy] });
      } else if (k === 'originY' && typeof v === 'number') {
        onUpdateGraphExpression(expr.id, { origin: [ox, clamp(v, -14, 14)] });
      } else if (k === 'adjX' && typeof v === 'number') {
        const nextOx = clamp(realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.x), -14, 14);
        onUpdateGraphExpression(expr.id, { origin: [nextOx, oy] });
      } else if (k === 'adjY' && typeof v === 'number') {
        const nextOy = clamp(realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.y), -14, 14);
        onUpdateGraphExpression(expr.id, { origin: [ox, nextOy] });
      } else if (k === 'tMin') {
        const s = typeof v === 'string' ? v.trim() : '';
        onUpdateGraphExpression(expr.id, { tMin: s || undefined });
      } else if (k === 'tMax') {
        const s = typeof v === 'string' ? v.trim() : '';
        onUpdateGraphExpression(expr.id, { tMax: s || undefined });
      } else if (k === 'steps') {
        onUpdateGraphExpression(expr.id, {
          steps: typeof v === 'number' ? Math.round(clamp(v, 8, 2000)) : undefined,
        });
      } else if (k === 'showKeyPoints' && typeof v === 'boolean') {
        onUpdateGraphExpression(expr.id, { showKeyPoints: v });
      }
    }
  };

  return (
    <SharedGrid
      ariaLabel="Graph Expressions Data Grid"
      columns={columns}
      rows={rows}
      onChange={handleChange}
      onSelectionChange={({ active }) => {
        const expr = graphExpressions[active.row];
        if (expr) onSelectGraphExpression(expr.id);
      }}
      onAction={({ rowKey, columnKey }) => {
        if (columnKey === 'duplicate') onDuplicateGraphExpression(rowKey);
        else if (columnKey === 'delete') onDeleteGraphExpression(rowKey);
      }}
    />
  );
};

// ============================================================================
// TAB 3: MATRICES (with Expandable Nested 3x3 Interactive Matrix Editor)
// ============================================================================

export interface MatricesSharedGridProps {
  matrixEquations: readonly PlacedMatrixEquation[];
  compiledEquations: ReadonlyMap<string, CompiledMatrix3x3>;
  paramValues: Record<string, number>;
  axisDomains: ControlAxisDomains;
  onSelectEquation: (id: string | null) => void;
  onUpdateEquation: (
    id: string,
    updater: (eq: PlacedMatrixEquation) => PlacedMatrixEquation
  ) => void;
  onDuplicateEquation: (id: string) => void;
  onDeleteEquation: (id: string) => void;
}

export const MatricesSharedGrid: React.FC<MatricesSharedGridProps> = ({
  matrixEquations,
  compiledEquations,
  paramValues,
  axisDomains,
  onSelectEquation,
  onUpdateEquation,
  onDuplicateEquation,
  onDeleteEquation,
}) => {
  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'expand', label: '', group: 'Matrix Equation', type: 'expand', width: 32, align: 'center' },
      { key: 'index', label: '#', group: 'Matrix Equation', type: 'readonly', width: 34, align: 'center' },
      {
        key: 'glyph',
        label: 'Glyph',
        group: 'Matrix Equation',
        type: 'text',
        width: 56,
        align: 'center',
        nullable: true,
        options: { maxLength: 2 },
      },
      {
        key: 'matrix',
        label: 'Matrix [[r1], [r2], [r3]]',
        group: 'Matrix Equation',
        type: 'matrix',
        width: 260,
        options: { mode: 'expression', rows: 3, cols: 3 },
      },
      { key: 'name', label: 'Name', group: 'Matrix Equation', type: 'text', width: 126, options: { maxLength: 32 } },
      {
        key: 'visible',
        label: 'Vis',
        group: 'Matrix Equation',
        type: 'boolean',
        width: 56,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      { key: 'color', label: 'Color', group: 'Matrix Equation', type: 'color', width: 98 },
      {
        key: 'simX',
        label: 'Sim X',
        group: 'Origin & Bounds',
        type: 'number',
        width: 74,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'simY',
        label: 'Sim Y',
        group: 'Origin & Bounds',
        type: 'number',
        width: 74,
        options: { decimals: 3, min: -14, max: 14, step: 0.05 },
      },
      {
        key: 'adjX',
        label: 'Adj X',
        group: 'Origin & Bounds',
        type: 'number',
        width: 80,
        options: { decimals: axisDomains.x.decimals, step: 0.1 },
      },
      {
        key: 'adjY',
        label: 'Adj Y',
        group: 'Origin & Bounds',
        type: 'number',
        width: 80,
        options: { decimals: axisDomains.y.decimals, step: 0.1 },
      },
      {
        key: 'clipRadius',
        label: 'Clip R',
        group: 'Origin & Bounds',
        type: 'number',
        width: 74,
        nullable: true,
        options: { decimals: 2, min: 0.25, max: 20, step: 0.1 },
      },
      {
        key: 'layerBands',
        label: 'Bands',
        group: 'Visual Layers',
        type: 'boolean',
        width: 58,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      {
        key: 'layerVectors',
        label: 'Vec',
        group: 'Visual Layers',
        type: 'boolean',
        width: 54,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      {
        key: 'layerGrid',
        label: 'Grid',
        group: 'Visual Layers',
        type: 'boolean',
        width: 54,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      {
        key: 'layerFolds',
        label: 'Folds',
        group: 'Visual Layers',
        type: 'boolean',
        width: 56,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      {
        key: 'layerZeros',
        label: 'Zeros',
        group: 'Visual Layers',
        type: 'boolean',
        width: 56,
        align: 'center',
        options: { trueLabel: 'On', falseLabel: 'Off' },
      },
      {
        key: 'warpStrength',
        label: 'Warp',
        group: 'Visual Layers',
        type: 'number',
        width: 72,
        options: { decimals: 2, min: 0, max: 2, step: 0.05 },
      },
      {
        key: 'opacity',
        label: 'Opacity',
        group: 'Modulus Shading',
        type: 'number',
        width: 74,
        options: { decimals: 2, min: 0, max: 1, step: 0.05 },
      },
      {
        key: 'bandSpacing',
        label: 'Spacing',
        group: 'Modulus Shading',
        type: 'number',
        width: 74,
        options: { decimals: 2, min: 0.1, max: 5, step: 0.05 },
      },
      {
        key: 'bandMode',
        label: 'Mode',
        group: 'Modulus Shading',
        type: 'enum',
        width: 96,
        options: {
          choices: [
            { value: 'continuous', label: 'Continuous' },
            { value: 'stepped', label: 'Stepped' },
          ],
        },
      },
      {
        key: 'bandContrast',
        label: 'Contrast',
        group: 'Modulus Shading',
        type: 'number',
        width: 76,
        options: { decimals: 2, min: 0, max: 2, step: 0.05 },
      },
      { key: 'eigen', label: 'λ (Origin)', group: 'Spectrum', type: 'readonly', width: 126, align: 'right' },
      {
        key: 'duplicate',
        label: 'Dup',
        group: 'Spectrum',
        type: 'action',
        width: 54,
        align: 'center',
        options: { label: 'Copy' },
      },
      {
        key: 'delete',
        label: 'Del',
        group: 'Spectrum',
        type: 'action',
        width: 54,
        align: 'center',
        options: { label: 'Del' },
      },
    ],
    [axisDomains.x.decimals, axisDomains.y.decimals]
  );

  const rows = useMemo(
    () =>
      matrixEquations.map((eq, idx) => {
        const compiled = compiledEquations.get(eq.id);
        const eigenLabel =
          compiled && !compiled.hasErrors
            ? formatEigenvaluesMat3(
                eigenvaluesMat3(evalCompiledMatrix3x3Numeric(compiled, paramValues, 0, 0))
              )
            : '—';
        return {
          id: eq.id,
          expand: false,
          index: String(idx + 1),
          glyph: eq.glyph ?? '',
          matrix: eq.matrix,
          name: eq.name,
          visible: eq.visible,
          color: hexToColorValue(eq.color),
          simX: eq.origin[0],
          simY: eq.origin[1],
          adjX: simToReal(eq.origin[0], DEFAULT_CALIBRATION_SPAN, axisDomains.x),
          adjY: simToReal(eq.origin[1], DEFAULT_CALIBRATION_SPAN, axisDomains.y),
          clipRadius: eq.clipRadius,
          layerBands: eq.layers.bands,
          layerVectors: eq.layers.vectors,
          layerGrid: eq.layers.warpedGrid,
          layerFolds: eq.layers.folds,
          layerZeros: eq.layers.zeroCurves,
          warpStrength: eq.layers.warpStrength,
          opacity: eq.shading.opacity,
          bandSpacing: eq.shading.bandSpacing,
          bandMode: eq.shading.bandMode,
          bandContrast: eq.shading.bandContrast,
          eigen: eigenLabel,
          duplicate: 'Copy',
          delete: 'Del',
        };
      }),
    [matrixEquations, compiledEquations, paramValues, axisDomains]
  );

  const handleChange = (ev: ChangeEvent) => {
    if (ev.phase === 'cancel') return;
    for (const item of ev.changes) {
      const eq = matrixEquations.find((m) => m.id === item.rowKey);
      if (!eq) continue;
      const k = item.columnKey;
      const v = item.value;

      if (k === 'glyph') {
        const s = typeof v === 'string' ? v.trim() : '';
        onUpdateEquation(eq.id, (prev) => ({ ...prev, glyph: s || undefined }));
      } else if (k === 'matrix' && Array.isArray(v) && v.length === 3) {
        const nextMat = v.map((row: unknown[]) =>
          [0, 1, 2].map((c) => String(row?.[c] ?? '0'))
        ) as unknown as Matrix3x3Exprs;
        onUpdateEquation(eq.id, (prev) => ({ ...prev, matrix: nextMat }));
      } else if (k === 'name' && typeof v === 'string') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, name: v }));
      } else if (k === 'visible' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, visible: v }));
      } else if (k === 'color') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          color: colorValueToHex(v, prev.color),
        }));
      } else if (k === 'simX' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          origin: [clamp(v, -14, 14), prev.origin[1]],
        }));
      } else if (k === 'simY' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          origin: [prev.origin[0], clamp(v, -14, 14)],
        }));
      } else if (k === 'adjX' && typeof v === 'number') {
        const nx = clamp(realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.x), -14, 14);
        onUpdateEquation(eq.id, (prev) => ({ ...prev, origin: [nx, prev.origin[1]] }));
      } else if (k === 'adjY' && typeof v === 'number') {
        const ny = clamp(realToSim(v, DEFAULT_CALIBRATION_SPAN, axisDomains.y), -14, 14);
        onUpdateEquation(eq.id, (prev) => ({ ...prev, origin: [prev.origin[0], ny] }));
      } else if (k === 'clipRadius') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          clipRadius: typeof v === 'number' ? clamp(v, 0.25, 20) : null,
        }));
      } else if (k === 'layerBands' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, layers: { ...prev.layers, bands: v } }));
      } else if (k === 'layerVectors' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, layers: { ...prev.layers, vectors: v } }));
      } else if (k === 'layerGrid' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, layers: { ...prev.layers, warpedGrid: v } }));
      } else if (k === 'layerFolds' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, layers: { ...prev.layers, folds: v } }));
      } else if (k === 'layerZeros' && typeof v === 'boolean') {
        onUpdateEquation(eq.id, (prev) => ({ ...prev, layers: { ...prev.layers, zeroCurves: v } }));
      } else if (k === 'warpStrength' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          layers: { ...prev.layers, warpStrength: clamp(v, 0, 2) },
        }));
      } else if (k === 'opacity' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          shading: { ...prev.shading, opacity: clamp(v, 0, 1) },
        }));
      } else if (k === 'bandSpacing' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          shading: { ...prev.shading, bandSpacing: clamp(v, 0.1, 5) },
        }));
      } else if (k === 'bandMode' && (v === 'continuous' || v === 'stepped')) {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          shading: { ...prev.shading, bandMode: v as EquationBandMode },
        }));
      } else if (k === 'bandContrast' && typeof v === 'number') {
        onUpdateEquation(eq.id, (prev) => ({
          ...prev,
          shading: { ...prev.shading, bandContrast: clamp(v, 0, 2) },
        }));
      }
    }
  };

  return (
    <SharedGrid
      ariaLabel="Matrix Equations Data Grid"
      columns={columns}
      rows={rows}
      onChange={handleChange}
      onSelectionChange={({ active }) => {
        const eq = matrixEquations[active.row];
        if (eq) onSelectEquation(eq.id);
      }}
      onAction={({ rowKey, columnKey }) => {
        if (columnKey === 'duplicate') onDuplicateEquation(rowKey);
        else if (columnKey === 'delete') onDeleteEquation(rowKey);
      }}
    />
  );
};

// ============================================================================
// TAB 6: PARTICLES (rAF-batched live telemetry via patchCells)
// ============================================================================

export interface ParticlesSharedGridProps {
  getParticlesSnapshot: () => readonly CatastropheParticle[];
  particleCount: number;
  particlesRunning: boolean;
  snapshotTick: number;
  graph: MultiverseGraph;
  axisDomains: ControlAxisDomains;
}

export const ParticlesSharedGrid: React.FC<ParticlesSharedGridProps> = ({
  getParticlesSnapshot,
  particleCount,
  particlesRunning,
  snapshotTick,
  graph,
  axisDomains,
}) => {
  const gridRef = useRef<SharedGridHandle | null>(null);
  const rowIdSignatureRef = useRef<string>('');
  const [structuralRows, setStructuralRows] = useState<Record<string, any>[]>([]);

  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'index', label: '#', group: 'Particle', type: 'readonly', width: 38, align: 'center' },
      { key: 'labelId', label: 'ID', group: 'Particle', type: 'readonly', width: 58, align: 'right' },
      { key: 'simX', label: 'Sim X', group: 'Location (Sim)', type: 'number', readonly: true, width: 78, options: { decimals: 3 } },
      { key: 'simY', label: 'Sim Y', group: 'Location (Sim)', type: 'number', readonly: true, width: 78, options: { decimals: 3 } },
      {
        key: 'adjX',
        label: 'Adj X',
        group: 'Adjusted Location',
        type: 'number',
        readonly: true,
        width: 82,
        options: { decimals: axisDomains.x.decimals },
      },
      {
        key: 'adjY',
        label: 'Adj Y',
        group: 'Adjusted Location',
        type: 'number',
        readonly: true,
        width: 82,
        options: { decimals: axisDomains.y.decimals },
      },
      { key: 'vx', label: 'Vx', group: 'Velocity', type: 'number', readonly: true, width: 76, options: { decimals: 3 } },
      { key: 'vy', label: 'Vy', group: 'Velocity', type: 'number', readonly: true, width: 76, options: { decimals: 3 } },
      { key: 'speed', label: '|V|', group: 'Velocity', type: 'number', readonly: true, width: 76, options: { decimals: 3 } },
      { key: 'regime', label: 'Regime', group: 'Trajectory State', type: 'readonly', width: 74, align: 'center' },
      { key: 'crossings', label: 'Crossings', group: 'Trajectory State', type: 'number', readonly: true, width: 82, options: { integer: true } },
      { key: 'age', label: 'Age (s)', group: 'Trajectory State', type: 'number', readonly: true, width: 74, options: { decimals: 1 } },
      { key: 'trailPts', label: 'Trail Pts', group: 'Trajectory State', type: 'number', readonly: true, width: 76, options: { integer: true } },
    ],
    [axisDomains.x.decimals, axisDomains.y.decimals]
  );

  const buildRow = (p: CatastropheParticle, idx: number) => ({
    id: String(p.id),
    index: String(idx + 1),
    labelId: `#${p.id}`,
    simX: p.x,
    simY: p.y,
    adjX: simToReal(p.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x),
    adjY: simToReal(p.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y),
    vx: p.vx,
    vy: p.vy,
    speed: Math.hypot(p.vx, p.vy),
    regime: graph.universes[p.universeIdx]?.id ?? `R${p.universeIdx}`,
    crossings: p.crossings,
    age: p.age,
    trailPts: p.trail.length,
  });

  // Sync structural row list when particle membership changes or manual refresh ticks;
  // stream live numeric cell deltas through rAF-batched `patchCells()` while running.
  useEffect(() => {
    const syncSnapshot = () => {
      const list = getParticlesSnapshot();
      const sig = list.map((p) => p.id).join(',');
      if (sig !== rowIdSignatureRef.current) {
        rowIdSignatureRef.current = sig;
        setStructuralRows(list.map((p, idx) => buildRow(p, idx)));
        return;
      }
      const handle = gridRef.current;
      if (!handle || list.length === 0) return;
      const patches: CellPatch[] = [];
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        const rk = String(p.id);
        patches.push(
          { rowKey: rk, columnKey: 'simX', value: p.x },
          { rowKey: rk, columnKey: 'simY', value: p.y },
          { rowKey: rk, columnKey: 'adjX', value: simToReal(p.x, DEFAULT_CALIBRATION_SPAN, axisDomains.x) },
          { rowKey: rk, columnKey: 'adjY', value: simToReal(p.y, DEFAULT_CALIBRATION_SPAN, axisDomains.y) },
          { rowKey: rk, columnKey: 'vx', value: p.vx },
          { rowKey: rk, columnKey: 'vy', value: p.vy },
          { rowKey: rk, columnKey: 'speed', value: Math.hypot(p.vx, p.vy) },
          { rowKey: rk, columnKey: 'regime', value: graph.universes[p.universeIdx]?.id ?? `R${p.universeIdx}` },
          { rowKey: rk, columnKey: 'crossings', value: p.crossings },
          { rowKey: rk, columnKey: 'age', value: p.age },
          { rowKey: rk, columnKey: 'trailPts', value: p.trail.length }
        );
      }
      handle.patchCells(patches);
    };

    syncSnapshot();
    if (!particlesRunning) return;
    const intervalId = window.setInterval(syncSnapshot, 120);
    return () => window.clearInterval(intervalId);
  }, [
    getParticlesSnapshot,
    particleCount,
    particlesRunning,
    snapshotTick,
    axisDomains,
    graph.universes,
  ]);

  return (
    <SharedGrid
      ref={gridRef}
      ariaLabel="Live Particles Telemetry Data Grid"
      columns={columns}
      rows={structuralRows}
    />
  );
};

// ============================================================================
// TAB 7: REGIMES
// ============================================================================

export interface RegimesSharedGridProps {
  graph: MultiverseGraph;
  onChangeGraph: (next: MultiverseGraph) => void;
}

export const RegimesSharedGrid: React.FC<RegimesSharedGridProps> = ({
  graph,
  onChangeGraph,
}) => {
  const columns = useMemo<ColumnDef[]>(
    () => [
      { key: 'index', label: '#', type: 'readonly', width: 40, align: 'center' },
      { key: 'id', label: 'Regime ID', type: 'readonly', width: 96 },
      { key: 'name', label: 'Regime Name', type: 'text', width: 220, options: { maxLength: 40 } },
      { key: 'skyMode', label: 'Sheet Surface', type: 'readonly', width: 140 },
      {
        key: 'connectedCount',
        label: 'Connected Generators',
        type: 'number',
        readonly: true,
        width: 145,
        options: { integer: true },
      },
      { key: 'verticalColor', label: 'Grid V Color', type: 'color', width: 118 },
      { key: 'horizontalColor', label: 'Grid H Color', type: 'color', width: 118 },
      { key: 'gridDims', label: 'Grid Dims', type: 'readonly', width: 92, align: 'right' },
    ],
    []
  );

  const rows = useMemo(
    () =>
      graph.universes.map((u, idx) => ({
        id: u.id,
        index: String(idx + 1),
        name: u.name,
        skyMode: u.skyMode,
        connectedCount: graph.wormholes.filter(
          (w) => w.mouthA.universeId === u.id || w.mouthB.universeId === u.id
        ).length,
        verticalColor: hexToColorValue(u.gridVerticalColor),
        horizontalColor: hexToColorValue(u.gridHorizontalColor),
        gridDims: `${u.gridCols}×${u.gridRows}`,
      })),
    [graph.universes, graph.wormholes]
  );

  const handleChange = (ev: ChangeEvent) => {
    if (ev.phase === 'cancel') return;
    for (const item of ev.changes) {
      const k = item.columnKey;
      const v = item.value;
      if (k === 'name' && typeof v === 'string') {
        onChangeGraph({
          ...graph,
          universes: graph.universes.map((node) =>
            node.id === item.rowKey ? { ...node, name: v } : node
          ),
        });
      } else if (k === 'verticalColor') {
        onChangeGraph({
          ...graph,
          universes: graph.universes.map((node) =>
            node.id === item.rowKey
              ? { ...node, gridVerticalColor: colorValueToHex(v, node.gridVerticalColor) }
              : node
          ),
        });
      } else if (k === 'horizontalColor') {
        onChangeGraph({
          ...graph,
          universes: graph.universes.map((node) =>
            node.id === item.rowKey
              ? { ...node, gridHorizontalColor: colorValueToHex(v, node.gridHorizontalColor) }
              : node
          ),
        });
      }
    }
  };

  return (
    <SharedGrid
      ariaLabel="Regimes Data Grid"
      columns={columns}
      rows={rows}
      onChange={handleChange}
    />
  );
};
