// @ts-check

import {
  formatMatrixTextBlock,
  normalizeMatrixTextInput,
  parseMatrixBlockTokens,
} from './matrixMath.js';
import { cleanFloat, formatCleanNumber, snapToStep } from './numberFormat.js';
import { createTypeRegistry } from './registry.js';
import { MIXED, hasMixedComponent, isMixed, isNullish } from './symbols.js';

/**
 * @typedef {import('./registry.js').CellType} CellType
 * @typedef {import('./registry.js').CellContext} CellContext
 * @typedef {import('./registry.js').ColorValue} ColorValue
 * @typedef {import('./registry.js').ParseResult} ParseResult
 * @typedef {import('./registry.js').TypeRegistry} TypeRegistry
 */

/**
 * Printable single-character key helper (ignores Ctrl/Meta/Alt shortcuts).
 * @param {{ key: string, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} ev
 * @returns {boolean}
 */
export function isPrintableKey(ev) {
  return Boolean(ev && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key && ev.key.length === 1);
}

/**
 * Safe equality helper that understands `MIXED`, arrays, and `ColorValue` objects.
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function safeEquals(a, b) {
  if (a === b) return true;
  if (isMixed(a) || isMixed(b)) return a === b;
  if (isNullish(a) || isNullish(b)) return a === b;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!safeEquals(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      const k = ka[i];
      if (!Object.prototype.hasOwnProperty.call(b, k) || !safeEquals(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/**
 * Safe serializer wrapper: `serialize` NEVER emits `MIXED` (returns `undefined` instead).
 * @param {CellType} typeDef
 * @param {any} value
 * @param {CellContext} [ctx]
 * @returns {any}
 */
export function safeSerializeValue(typeDef, value, ctx) {
  if (hasMixedComponent(value)) return undefined;
  if (isNullish(value)) return null;
  if (typeof typeDef.serialize === 'function') {
    const out = typeDef.serialize(value, ctx);
    return hasMixedComponent(out) ? undefined : out;
  }
  return value;
}

/**
 * Formats a value using grid-level `MIXED` / `null` interception first.
 * @param {CellType} typeDef
 * @param {any} value
 * @param {CellContext} ctx
 * @returns {string}
 */
export function formatCellValue(typeDef, value, ctx) {
  if (isMixed(value)) return 'Multiple';
  if (isNullish(value)) return ctx?.options?.nullLabel ?? '—';
  return typeDef.format(value, ctx);
}

/** @type {CellType} */
export const textType = {
  name: 'text',
  defaults: { trim: false, allowEmpty: true, maxLength: null, nullable: false },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw)) {
      if (opts.nullable) return { ok: true, value: null };
      if (opts.allowEmpty !== false) return { ok: true, value: '' };
      return { ok: false, error: 'Text cannot be empty' };
    }
    let s = String(raw);
    if (opts.trim) s = s.trim();
    return this.validate ? this.validate(s, ctx) : { ok: true, value: s };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Text required' };
    }
    let s = String(value);
    if (opts.trim) s = s.trim();
    if (opts.allowEmpty === false && s.length === 0) {
      return { ok: false, error: 'Text cannot be empty' };
    }
    if (typeof opts.maxLength === 'number' && opts.maxLength >= 0 && s.length > opts.maxLength) {
      return { ok: false, error: `Maximum length is ${opts.maxLength}` };
    }
    return { ok: true, value: s };
  },
  format(value) {
    if (isNullish(value)) return '';
    return String(value);
  },
  serialize(value) {
    return isNullish(value) ? null : String(value);
  },
  equals: safeEquals,
  compare(a, b) {
    return String(a ?? '').localeCompare(String(b ?? ''));
  },
  editor: { kind: 'inline' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === 'F2') return 'edit';
    if (isPrintableKey(ev)) return 'edit';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Text';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : String(value ?? '')}` };
  },
};

const STRICT_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/**
 * @param {string} str
 * @param {Record<string, any>} opts
 * @returns {{ numStr: string, matchedUnit: string | null }}
 */
function stripNumberUnit(str, opts) {
  /** @type {string[]} */
  const allowedUnits = [];
  if (typeof opts.unit === 'string' && opts.unit.trim()) allowedUnits.push(opts.unit.trim());
  if (Array.isArray(opts.units)) {
    for (const u of opts.units) {
      if (typeof u === 'string' && u.trim()) allowedUnits.push(u.trim());
    }
  }
  allowedUnits.sort((a, b) => b.length - a.length);
  for (const unit of allowedUnits) {
    if (str.toLowerCase().endsWith(unit.toLowerCase())) {
      const prefix = str.slice(0, str.length - unit.length).trim();
      if (prefix.length > 0) return { numStr: prefix, matchedUnit: unit };
    }
  }
  return { numStr: str, matchedUnit: null };
}

/** @type {CellType} */
export const numberType = {
  name: 'number',
  defaults: {
    min: -Infinity,
    max: Infinity,
    step: null,
    integer: false,
    decimals: null,
    unit: '',
    nullable: false,
    scrub: true,
  },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw)) {
      return opts.nullable
        ? { ok: true, value: null }
        : { ok: false, error: 'Number cannot be empty' };
    }
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) return { ok: false, error: 'Number must be finite' };
      return this.validate ? this.validate(cleanFloat(raw), ctx) : { ok: true, value: cleanFloat(raw) };
    }
    const normalized = normalizeMatrixTextInput(String(raw)).trim();
    if (normalized.length === 0) {
      return opts.nullable
        ? { ok: true, value: null }
        : { ok: false, error: 'Number cannot be empty' };
    }
    const { numStr } = stripNumberUnit(normalized, opts);
    if (numStr.includes(',')) {
      return { ok: false, error: 'Use "." as the decimal separator (commas are not accepted)' };
    }
    if (!STRICT_NUMBER_RE.test(numStr)) {
      return { ok: false, error: `Invalid number "${normalized}"` };
    }
    const n = Number(numStr);
    if (!Number.isFinite(n)) {
      return { ok: false, error: `Invalid number "${normalized}"` };
    }
    return this.validate ? this.validate(cleanFloat(n), ctx) : { ok: true, value: cleanFloat(n) };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable
        ? { ok: true, value: null }
        : { ok: false, error: 'Number cannot be empty' };
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { ok: false, error: 'Number must be finite' };
    }
    let v = cleanFloat(value);
    if (opts.integer) {
      v = Math.round(v);
    } else if (typeof opts.step === 'number' && Number.isFinite(opts.step) && opts.step > 0 && opts.snapToStep) {
      const base = Number.isFinite(opts.min) ? opts.min : 0;
      v = snapToStep(v, opts.step, base);
    }
    if (typeof opts.min === 'number' && Number.isFinite(opts.min) && v < opts.min) v = opts.min;
    if (typeof opts.max === 'number' && Number.isFinite(opts.max) && v > opts.max) v = opts.max;
    if (opts.integer) v = Math.round(v);
    v = cleanFloat(v);
    return { ok: true, value: v };
  },
  format(value, ctx) {
    if (isNullish(value)) return '';
    const opts = ctx?.options ?? {};
    const dec = opts.integer ? 0 : typeof opts.decimals === 'number' ? opts.decimals : undefined;
    const base = formatCleanNumber(Number(value), dec);
    const unit = typeof opts.unit === 'string' && opts.unit.length > 0 ? opts.unit : '';
    return unit ? `${base}${unit}` : base;
  },
  serialize(value) {
    return isNullish(value) ? null : cleanFloat(Number(value));
  },
  equals(a, b) {
    if (a === b) return true;
    if (isMixed(a) || isMixed(b) || isNullish(a) || isNullish(b)) return false;
    return cleanFloat(Number(a)) === cleanFloat(Number(b));
  },
  compare(a, b) {
    const na = isNullish(a) ? -Infinity : Number(a);
    const nb = isNullish(b) ? -Infinity : Number(b);
    return na - nb;
  },
  editor: { kind: 'inline' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === 'F2') return 'edit';
    if (isPrintableKey(ev) && /[0-9.+\-\u2212]/.test(ev.key)) return 'edit';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Number';
    const text = isMixed(value) ? 'Multiple' : isNullish(value) ? 'Empty' : this.format(value, ctx);
    return { role: 'gridcell', label: `${label}: ${text}` };
  },
};

/** @type {CellType} */
export const booleanType = {
  name: 'boolean',
  defaults: { trueLabel: 'On', falseLabel: 'Off', nullable: false },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Boolean required' };
    }
    if (typeof raw === 'boolean') return { ok: true, value: raw };
    if (typeof raw === 'number') {
      if (raw === 1) return { ok: true, value: true };
      if (raw === 0) return { ok: true, value: false };
      return { ok: false, error: `Invalid boolean number ${raw}` };
    }
    const s = String(raw).trim().toLowerCase();
    if (s === 'true' || s === 'on' || s === 'yes' || s === '1') return { ok: true, value: true };
    if (s === 'false' || s === 'off' || s === 'no' || s === '0') return { ok: true, value: false };
    return { ok: false, error: `Invalid boolean "${raw}"` };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Boolean required' };
    }
    if (typeof value !== 'boolean') return { ok: false, error: 'Expected boolean' };
    return { ok: true, value };
  },
  format(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) return '—';
    return value ? String(opts.trueLabel ?? 'On') : String(opts.falseLabel ?? 'Off');
  },
  serialize(value) {
    return isNullish(value) ? null : Boolean(value);
  },
  equals: safeEquals,
  compare(a, b) {
    return Number(Boolean(a)) - Number(Boolean(b));
  },
  editor: { kind: 'none' },
  keys(ev) {
    if (ev.key === ' ' || ev.key === 'Enter') return 'toggle';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Toggle';
    const stateVal = isMixed(value) ? 'mixed' : Boolean(value);
    return {
      role: 'gridcell',
      label: `${label}: ${isMixed(value) ? 'Multiple' : this.format(value, ctx)}`,
      state: { 'aria-pressed': String(stateVal) },
    };
  },
};

/**
 * Normalizes enum choice definitions.
 * @param {CellContext} ctx
 * @returns {Array<{ value: string | number, label: string, icon?: string, disabled?: boolean }>}
 */
export function getEnumChoices(ctx) {
  const opts = ctx?.options ?? {};
  const raw = opts.choices ?? opts.items ?? opts.values ?? [];
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (item !== null && typeof item === 'object') {
      return {
        value: item.value,
        label: item.label !== undefined ? String(item.label) : String(item.value),
        icon: item.icon,
        disabled: Boolean(item.disabled),
      };
    }
    return { value: item, label: String(item) };
  });
}

/** @type {CellType} */
export const enumType = {
  name: 'enum',
  defaults: { choices: [], nullable: false },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw) || (typeof raw === 'string' && raw.trim() === '')) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Selection required' };
    }
    const choices = getEnumChoices(ctx);
    for (const c of choices) {
      if (c.value === raw) {
        if (c.disabled) return { ok: false, error: `Option "${c.label}" is disabled` };
        return { ok: true, value: c.value };
      }
    }
    const s = String(raw).trim();
    const lower = s.toLowerCase();
    for (const c of choices) {
      if (String(c.value) === s || c.label.toLowerCase() === lower) {
        if (c.disabled) return { ok: false, error: `Option "${c.label}" is disabled` };
        return { ok: true, value: c.value };
      }
    }
    return { ok: false, error: `Unknown option "${raw}"` };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Selection required' };
    }
    const choices = getEnumChoices(ctx);
    if (choices.length === 0) return { ok: true, value };
    const found = choices.find((c) => c.value === value);
    if (!found) return { ok: false, error: `Value "${value}" is not in allowed choices` };
    if (found.disabled) return { ok: false, error: `Option "${found.label}" is disabled` };
    return { ok: true, value: found.value };
  },
  format(value, ctx) {
    if (isNullish(value)) return '—';
    const choices = getEnumChoices(ctx);
    const found = choices.find((c) => c.value === value);
    return found ? found.label : String(value);
  },
  serialize(value) {
    return isNullish(value) ? null : value;
  },
  equals: safeEquals,
  compare(a, b, ctx) {
    const choices = ctx ? getEnumChoices(ctx) : [];
    const ia = choices.findIndex((c) => c.value === a);
    const ib = choices.findIndex((c) => c.value === b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    return String(a ?? '').localeCompare(String(b ?? ''));
  },
  editor: { kind: 'inline' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'F2') return 'open';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Select';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : this.format(value, ctx)}` };
  },
};

/** @param {number} n */
function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** @param {number} a */
function clampAlpha(a) {
  return cleanFloat(Math.max(0, Math.min(1, a)));
}

/**
 * Formats an RGBA or palette-slot color value.
 * @param {ColorValue} color
 * @returns {string}
 */
export function formatColorValue(color) {
  if (!color || typeof color !== 'object') return '';
  if (color.kind === 'slot') {
    return `${color.side}:${color.id}`;
  }
  if (color.kind === 'rgba') {
    /** @param {number} n */
    const hex = (n) => clampByte(n).toString(16).padStart(2, '0');
    const base = `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
    if (isMixed(color.a)) return `${base} (α: Multiple)`;
    if (typeof color.a === 'number' && color.a < 1) {
      return `${base}${hex(color.a * 255)}`;
    }
    return base;
  }
  return '';
}

/**
 * Parses hex, `slot:fg:id` / `fg:id`, or structured color object.
 * @param {any} raw
 * @returns {ParseResult}
 */
export function parseColorInput(raw) {
  if (raw && typeof raw === 'object') {
    if (raw.kind === 'slot') {
      const side = raw.side === 'bg' ? 'bg' : raw.side === 'fg' ? 'fg' : null;
      const id = typeof raw.id === 'string' ? raw.id.trim() : '';
      if (!side || !id) return { ok: false, error: 'Color slot requires side ("fg"|"bg") and non-empty id' };
      return { ok: true, value: { kind: 'slot', side, id } };
    }
    if (raw.kind === 'rgba') {
      if (!Number.isFinite(raw.r) || !Number.isFinite(raw.g) || !Number.isFinite(raw.b)) {
        return { ok: false, error: 'RGBA channels must be finite numbers' };
      }
      const a = isMixed(raw.a)
        ? MIXED
        : raw.a === undefined
          ? 1
          : Number.isFinite(raw.a)
            ? clampAlpha(raw.a)
            : NaN;
      if (!isMixed(a) && !Number.isFinite(a)) {
        return { ok: false, error: 'RGBA alpha must be a finite number' };
      }
      return {
        ok: true,
        value: { kind: 'rgba', r: clampByte(raw.r), g: clampByte(raw.g), b: clampByte(raw.b), a },
      };
    }
    return { ok: false, error: 'Unknown color object shape' };
  }

  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, error: 'Color cannot be empty' };

  const slotMatch = /^(?:slot:)?(fg|bg):([a-zA-Z0-9._-]+)$/.exec(s);
  if (slotMatch) {
    return { ok: true, value: { kind: 'slot', side: /** @type {'fg' | 'bg'} */ (slotMatch[1]), id: slotMatch[2] } };
  }

  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (!/^[0-9a-fA-F]+$/.test(h)) {
      return { ok: false, error: `Invalid hex color "${s}"` };
    }
    if (h.length === 3 || h.length === 4) {
      const r = parseInt(h[0] + h[0], 16);
      const g = parseInt(h[1] + h[1], 16);
      const b = parseInt(h[2] + h[2], 16);
      const a = h.length === 4 ? clampAlpha(parseInt(h[3] + h[3], 16) / 255) : 1;
      return { ok: true, value: { kind: 'rgba', r, g, b, a } };
    }
    if (h.length === 6 || h.length === 8) {
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      const a = h.length === 8 ? clampAlpha(parseInt(h.slice(6, 8), 16) / 255) : 1;
      return { ok: true, value: { kind: 'rgba', r, g, b, a } };
    }
    return { ok: false, error: `Invalid hex length in "${s}"` };
  }

  return { ok: false, error: `Unrecognized color "${s}"` };
}

/** @type {CellType} */
export const colorType = {
  name: 'color',
  defaults: { nullable: false, alpha: true },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw) || (typeof raw === 'string' && raw.trim() === '')) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Color required' };
    }
    return parseColorInput(raw);
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Color required' };
    }
    return parseColorInput(value);
  },
  format(value) {
    if (isNullish(value)) return '—';
    return formatColorValue(value);
  },
  serialize(value) {
    if (isNullish(value) || hasMixedComponent(value)) return undefined;
    if (value.kind === 'slot') return { kind: 'slot', side: value.side, id: value.id };
    if (value.kind === 'rgba') {
      return {
        kind: 'rgba',
        r: clampByte(value.r),
        g: clampByte(value.g),
        b: clampByte(value.b),
        a: clampAlpha(value.a),
      };
    }
    return null;
  },
  equals: safeEquals,
  compare(a, b) {
    return formatColorValue(a).localeCompare(formatColorValue(b));
  },
  editor: { kind: 'popover' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'F2') return 'open';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Color';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : formatColorValue(value) || 'None'}` };
  },
};

/** @type {CellType} */
export const thumbnailType = {
  name: 'thumbnail',
  defaults: { size: 28 },
  parse() {
    return { ok: false, error: 'Thumbnail cells are read-only' };
  },
  format(_value, ctx) {
    return ctx?.column?.label || 'Preview';
  },
  serialize() {
    return null;
  },
  equals: safeEquals,
  editor: { kind: 'none' },
  keys() {
    return null;
  },
  a11y(_value, ctx) {
    return { role: 'gridcell', label: `${ctx?.column?.label || 'Thumbnail'} preview` };
  },
};

/** @type {CellType} */
export const actionType = {
  name: 'action',
  defaults: { actionLabel: 'Run' },
  parse() {
    return { ok: false, error: 'Action cells cannot be edited' };
  },
  format(value, ctx) {
    return String(value ?? ctx?.options?.actionLabel ?? ctx?.column?.label ?? 'Action');
  },
  serialize() {
    return null;
  },
  equals: () => true,
  editor: { kind: 'none' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === ' ') return 'action';
    return null;
  },
  a11y(value, ctx) {
    return { role: 'gridcell', label: this.format(value, ctx) };
  },
};

/** @type {CellType} */
export const expandType = {
  name: 'expand',
  defaults: {},
  parse(raw) {
    return { ok: true, value: Boolean(raw) };
  },
  format(value) {
    return value ? 'Expanded' : 'Collapsed';
  },
  serialize(value) {
    return Boolean(value);
  },
  equals: safeEquals,
  editor: { kind: 'none' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === ' ') return 'expand';
    return null;
  },
  a11y(value, ctx) {
    const expanded = Boolean(value);
    return {
      role: 'gridcell',
      label: `${ctx?.column?.label || 'Detail'}: ${expanded ? 'Expanded' : 'Collapsed'}`,
      state: { 'aria-expanded': String(expanded) },
    };
  },
};

/** @type {CellType} */
export const matrixType = {
  name: 'matrix',
  defaults: { rows: null, cols: null, mode: 'numeric', decimals: null, compact: true },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    const mode = opts.mode === 'expression' ? 'expression' : 'numeric';
    if (isNullish(raw)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Matrix required' };
    }
    if (Array.isArray(raw)) {
      return this.validate ? this.validate(raw, ctx) : { ok: true, value: raw };
    }
    const tokens = parseMatrixBlockTokens(String(raw));
    if (tokens.length === 0) {
      return { ok: false, error: 'Matrix cannot be empty' };
    }
    /** @type {(number | string)[][]} */
    const parsed = [];
    for (let r = 0; r < tokens.length; r++) {
      /** @type {(number | string)[]} */
      const row = [];
      for (let c = 0; c < tokens[r].length; c++) {
        const tok = tokens[r][c].trim();
        if (mode === 'numeric') {
          if (tok.includes(',') || !STRICT_NUMBER_RE.test(tok)) {
            return { ok: false, error: `Invalid number "${tok}" at (${r + 1}, ${c + 1})` };
          }
          const n = Number(tok);
          if (!Number.isFinite(n)) {
            return { ok: false, error: `Invalid number "${tok}" at (${r + 1}, ${c + 1})` };
          }
          row.push(cleanFloat(n));
        } else {
          row.push(tok);
        }
      }
      parsed.push(row);
    }
    return this.validate ? this.validate(parsed, ctx) : { ok: true, value: parsed };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    const mode = opts.mode === 'expression' ? 'expression' : 'numeric';
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Matrix required' };
    }
    if (!Array.isArray(value) || value.length === 0) {
      return { ok: false, error: 'Matrix must be a non-empty 2D array' };
    }
    const expectedCols = typeof opts.cols === 'number' ? opts.cols : value[0]?.length ?? 0;
    if (typeof opts.rows === 'number' && value.length !== opts.rows) {
      return { ok: false, error: `Expected ${opts.rows} rows, got ${value.length}` };
    }
    if (expectedCols <= 0) {
      return { ok: false, error: 'Matrix rows cannot be empty' };
    }
    /** @type {(number | string | typeof MIXED)[][]} */
    const normalized = [];
    for (let r = 0; r < value.length; r++) {
      const row = value[r];
      if (!Array.isArray(row) || row.length !== expectedCols) {
        return { ok: false, error: `Row ${r + 1} expected ${expectedCols} columns` };
      }
      /** @type {(number | string | typeof MIXED)[]} */
      const outRow = [];
      for (let c = 0; c < row.length; c++) {
        const cell = row[c];
        if (isMixed(cell)) {
          outRow.push(MIXED);
          continue;
        }
        if (mode === 'numeric') {
          const n = typeof cell === 'number' ? cell : Number(String(cell).trim());
          if (!Number.isFinite(n)) {
            return { ok: false, error: `Non-numeric cell at (${r + 1}, ${c + 1})` };
          }
          outRow.push(cleanFloat(n));
        } else {
          const s = typeof cell === 'number' ? formatCleanNumber(cell) : String(cell ?? '').trim();
          if (typeof opts.evaluateCell === 'function') {
            const check = opts.evaluateCell(s, r, c);
            if (check && check.ok === false) {
              return { ok: false, error: check.error || `Invalid expression at (${r + 1}, ${c + 1})` };
            }
          }
          outRow.push(s);
        }
      }
      normalized.push(outRow);
    }
    return { ok: true, value: normalized };
  },
  format(value, ctx) {
    if (isNullish(value)) return '—';
    const opts = ctx?.options ?? {};
    return formatMatrixTextBlock(value, {
      compact: opts.compact !== false,
      decimals: typeof opts.decimals === 'number' ? opts.decimals : undefined,
    });
  },
  serialize(value) {
    if (isNullish(value) || hasMixedComponent(value)) return undefined;
    return value.map((/** @type {any[]} */ row) => row.slice());
  },
  equals: safeEquals,
  editor: { kind: 'nested' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === 'F2') return 'open';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Matrix';
    const dims = Array.isArray(value) ? `${value.length}x${value[0]?.length ?? 0}` : 'Empty';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : dims}` };
  },
};

/** @type {CellType} */
export const vectorType = {
  name: 'vector',
  defaults: { length: 3, min: -Infinity, max: Infinity, step: null, decimals: null, nullable: false },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Vector required' };
    }
    if (Array.isArray(raw)) {
      return this.validate ? this.validate(raw, ctx) : { ok: true, value: raw };
    }
    let s = normalizeMatrixTextInput(String(raw)).trim();
    if (!s) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Vector cannot be empty' };
    }
    if ((s.startsWith('[') && s.endsWith(']')) || (s.startsWith('(') && s.endsWith(')'))) {
      s = s.slice(1, -1).trim();
    }
    const parts = s.includes(',') || s.includes('\t')
      ? s.split(/[,\t]+/).map((p) => p.trim()).filter((p) => p.length > 0)
      : s.split(/\s+/).filter((p) => p.length > 0);
    /** @type {(number | typeof MIXED)[]} */
    const nums = [];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].toLowerCase() === 'multiple') {
        nums.push(MIXED);
        continue;
      }
      if (!STRICT_NUMBER_RE.test(parts[i])) {
        return { ok: false, error: `Invalid vector component "${parts[i]}"` };
      }
      const n = Number(parts[i]);
      if (!Number.isFinite(n)) return { ok: false, error: `Invalid vector component "${parts[i]}"` };
      nums.push(cleanFloat(n));
    }
    return this.validate ? this.validate(nums, ctx) : { ok: true, value: nums };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Vector required' };
    }
    if (!Array.isArray(value)) return { ok: false, error: 'Expected vector array' };
    const expectedLen = typeof opts.length === 'number' ? opts.length : 3;
    if (value.length !== expectedLen) {
      return { ok: false, error: `Expected ${expectedLen} components, got ${value.length}` };
    }
    /** @type {(number | typeof MIXED)[]} */
    const out = [];
    for (let i = 0; i < expectedLen; i++) {
      const comp = value[i];
      if (isMixed(comp)) {
        out.push(MIXED);
        continue;
      }
      if (typeof comp !== 'number' || !Number.isFinite(comp)) {
        return { ok: false, error: `Component ${i + 1} must be a finite number` };
      }
      let v = cleanFloat(comp);
      const minVal = Array.isArray(opts.min) ? opts.min[i] : opts.min;
      const maxVal = Array.isArray(opts.max) ? opts.max[i] : opts.max;
      if (typeof minVal === 'number' && Number.isFinite(minVal) && v < minVal) v = minVal;
      if (typeof maxVal === 'number' && Number.isFinite(maxVal) && v > maxVal) v = maxVal;
      out.push(cleanFloat(v));
    }
    return { ok: true, value: out };
  },
  format(value, ctx) {
    if (isNullish(value)) return '—';
    if (!Array.isArray(value)) return String(value);
    const dec = typeof ctx?.options?.decimals === 'number' ? ctx.options.decimals : undefined;
    return value
      .map((v) => (isMixed(v) ? 'Multiple' : formatCleanNumber(Number(v), dec)))
      .join(', ');
  },
  serialize(value) {
    if (isNullish(value) || hasMixedComponent(value)) return undefined;
    return value.map((/** @type {any} */ v) => cleanFloat(Number(v)));
  },
  equals: safeEquals,
  editor: { kind: 'inline' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === 'F2') return 'edit';
    if (isPrintableKey(ev) && /[0-9.+\-\u2212[\](]/.test(ev.key)) return 'edit';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Vector';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : this.format(value, ctx)}` };
  },
};

/** @type {CellType} */
export const pickerType = {
  name: 'picker',
  defaults: { validIds: null, allowUnknown: true, nullable: false },
  parse(raw, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(raw) || (typeof raw === 'string' && raw.trim() === '')) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Selection required' };
    }
    const id = String(raw).trim();
    return this.validate ? this.validate(id, ctx) : { ok: true, value: id };
  },
  validate(value, ctx) {
    const opts = ctx?.options ?? {};
    if (isNullish(value)) {
      return opts.nullable ? { ok: true, value: null } : { ok: false, error: 'Selection required' };
    }
    const id = String(value);
    if (Array.isArray(opts.validIds) && opts.allowUnknown === false && !opts.validIds.includes(id)) {
      return { ok: false, error: `Unknown picker id "${id}"` };
    }
    return { ok: true, value: id };
  },
  format(value, ctx) {
    if (isNullish(value)) return '—';
    const id = String(value);
    if (typeof ctx?.resolvePickerLabel === 'function') {
      const resolved = ctx.resolvePickerLabel(id, ctx);
      if (resolved) return resolved;
    }
    if (typeof ctx?.options?.formatLabel === 'function') {
      return String(ctx.options.formatLabel(id, ctx));
    }
    return id;
  },
  serialize(value) {
    return isNullish(value) ? null : String(value);
  },
  equals: safeEquals,
  compare(a, b, ctx) {
    const safeCtx = ctx ?? /** @type {CellContext} */ ({ column: { key: '', label: '' }, options: {} });
    return this.format(a, safeCtx).localeCompare(this.format(b, safeCtx));
  },
  editor: { kind: 'popover' },
  keys(ev) {
    if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'F2') return 'open';
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Picker';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : this.format(value, ctx)}` };
  },
};

/** @type {CellType} */
export const readonlyType = {
  name: 'readonly',
  defaults: { decimals: null, unit: '' },
  parse() {
    return { ok: false, error: 'Cell is read-only' };
  },
  format(value, ctx) {
    if (isNullish(value)) return '—';
    const opts = ctx?.options ?? {};
    if (typeof opts.formatter === 'function') return String(opts.formatter(value, ctx));
    if (typeof value === 'number') {
      const dec = typeof opts.decimals === 'number' ? opts.decimals : undefined;
      const s = formatCleanNumber(value, dec);
      return opts.unit ? `${s}${opts.unit}` : s;
    }
    return String(value);
  },
  serialize(value) {
    return isNullish(value) ? null : value;
  },
  equals: safeEquals,
  compare(a, b) {
    if (typeof a === 'number' && typeof b === 'number') return a - b;
    return String(a ?? '').localeCompare(String(b ?? ''));
  },
  editor: { kind: 'none' },
  keys() {
    return null;
  },
  a11y(value, ctx) {
    const label = ctx?.column?.label || 'Value';
    return { role: 'gridcell', label: `${label}: ${isMixed(value) ? 'Multiple' : this.format(value, ctx)}` };
  },
};

/** @type {CellType[]} */
export const BUILTIN_CELL_TYPES = [
  textType,
  numberType,
  booleanType,
  enumType,
  colorType,
  thumbnailType,
  actionType,
  expandType,
  matrixType,
  vectorType,
  pickerType,
  readonlyType,
];

/**
 * Creates a fresh TypeRegistry pre-populated with all 12 v1 built-in types.
 * @returns {TypeRegistry}
 */
export function createDefaultRegistry() {
  return createTypeRegistry(BUILTIN_CELL_TYPES);
}
