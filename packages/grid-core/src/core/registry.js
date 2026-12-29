// @ts-check

/**
 * @typedef {Object} ParseResult
 * @property {boolean} ok
 * @property {any} [value]
 * @property {string} [error]
 */

/**
 * @typedef {Object} A11yDescriptor
 * @property {string} [role]
 * @property {string} label
 * @property {Record<string, string | boolean>} [state]
 */

/**
 * @typedef {Object} CellContext
 * @property {ColumnDef} column
 * @property {Record<string, any>} [row]
 * @property {string} [rowKey]
 * @property {number} [rowIndex]
 * @property {number} [colIndex]
 * @property {Record<string, any>} options
 * @property {TypeRegistry} [registry]
 * @property {(color: ColorValue) => string | null} [resolveColor]
 * @property {(id: string, ctx: CellContext) => string} [resolvePickerLabel]
 * @property {(ctx: CellContext) => void} [onAction]
 */

/**
 * @typedef {{ kind: 'slot', side: 'fg' | 'bg', id: string } | { kind: 'rgba', r: number, g: number, b: number, a: number | symbol }} ColorValue
 */

/**
 * @typedef {Object} CellEditorSpec
 * @property {'inline' | 'popover' | 'nested' | 'none'} kind
 * @property {(td: HTMLElement, value: any, ctx: CellContext, done: (result: { committed: boolean, value?: any, cancelled?: boolean }) => void) => (() => void) | void} [open]
 */

/**
 * @typedef {Object} CellType
 * @property {string} name
 * @property {string} [baseType]
 * @property {Record<string, any>} [defaults]
 * @property {(raw: any, ctx: CellContext) => ParseResult} parse
 * @property {(value: any, ctx: CellContext) => string} format
 * @property {(value: any, ctx: CellContext) => ParseResult} [validate]
 * @property {(value: any, ctx?: CellContext) => any} [serialize]
 * @property {(a: any, b: any, ctx?: CellContext) => boolean} [equals]
 * @property {(a: any, b: any, ctx?: CellContext) => number} [compare]
 * @property {(td: HTMLElement, value: any, ctx: CellContext) => void} [render]
 * @property {CellEditorSpec} [editor]
 * @property {(event: { key: string, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean, altKey?: boolean }, value: any, ctx: CellContext) => 'edit' | 'toggle' | 'open' | 'commit' | 'cancel' | 'action' | 'expand' | null} [keys]
 * @property {(value: any, ctx: CellContext) => A11yDescriptor} a11y
 */

/**
 * @typedef {Object} ColumnDef
 * @property {string} key
 * @property {string} label
 * @property {string} [group]
 * @property {string} [type]
 * @property {number} [width]
 * @property {number} [minWidth]
 * @property {boolean} [hidden]
 * @property {'left' | 'center' | 'right'} [align]
 * @property {boolean} [nullable]
 * @property {boolean} [readonly]
 * @property {string} [className]
 * @property {Record<string, any>} [options]
 * @property {(row: any, ctx: CellContext) => any} [getValue]
 * @property {(row: any, ctx: CellContext) => void} [onAction]
 * @property {(canvas: HTMLCanvasElement, row: any, ctx: CellContext) => void} [draw]
 * @property {(row: any, ctx: CellContext) => string | number} [getThumbnailKey]
 * @property {(row: any, ctx: CellContext) => HTMLElement | null} [renderDetail]
 * @property {(ctx: { value: any, row: any, column: ColumnDef, anchorEl: HTMLElement, commit: (val: any) => void, close: () => void }) => { element: HTMLElement, presentation?: 'popover' | 'modal', destroy?: () => void } | void} [openPicker]
 */

/**
 * @typedef {Object} PropertyRowDef
 * @property {string} key
 * @property {string} label
 * @property {string} type
 * @property {any} value
 * @property {Record<string, any>} [options]
 */

/**
 * @typedef {Object} ChangeItem
 * @property {string} rowKey
 * @property {string} columnKey
 * @property {any} value
 * @property {any} previousValue
 * @property {any} serialized
 */

/**
 * @typedef {Object} ChangeEvent
 * @property {'preview' | 'commit' | 'cancel'} phase
 * @property {string} transactionId
 * @property {'edit' | 'scrub' | 'paste' | 'op' | 'reorder' | 'toggle' | 'picker'} source
 * @property {ChangeItem[]} changes
 */

/**
 * @typedef {Object} TypeRegistry
 * @property {(typeDef: CellType) => TypeRegistry} register
 * @property {(name: string) => CellType | undefined} get
 * @property {(name: string) => boolean} has
 * @property {() => string[]} list
 * @property {(baseName: string, overrides: Partial<CellType> & { name: string, [key: string]: any }) => CellType} extend
 */

const RESERVED_TYPE_KEYS = new Set([
  'name',
  'baseType',
  'defaults',
  'parse',
  'format',
  'validate',
  'serialize',
  'equals',
  'compare',
  'render',
  'editor',
  'keys',
  'a11y',
]);

/**
 * Creates a mutable CellType registry supporting `register`, `get`, `has`, `list`, and `extend`.
 * @param {CellType[]} [builtins=[]]
 * @returns {TypeRegistry}
 */
export function createTypeRegistry(builtins = []) {
  /** @type {Map<string, CellType>} */
  const map = new Map();

  /** @type {TypeRegistry} */
  const registry = {
    register(typeDef) {
      if (!typeDef || typeof typeDef.name !== 'string' || !typeDef.name.trim()) {
        throw new Error('CellType requires a non-empty string name');
      }
      map.set(typeDef.name, typeDef);
      return registry;
    },

    get(name) {
      return map.get(name);
    },

    has(name) {
      return map.has(name);
    },

    list() {
      return Array.from(map.keys());
    },

    extend(baseName, overrides) {
      const base = map.get(baseName);
      if (!base) {
        throw new Error(`Cannot extend unknown cell type "${baseName}"`);
      }
      if (!overrides || typeof overrides.name !== 'string' || !overrides.name.trim()) {
        throw new Error('registry.extend() requires overrides.name');
      }

      /** @type {Record<string, any>} */
      const extraDefaults = {};
      for (const [k, v] of Object.entries(overrides)) {
        if (!RESERVED_TYPE_KEYS.has(k)) {
          extraDefaults[k] = v;
        }
      }

      const mergedDefaults = {
        ...(base.defaults ?? {}),
        ...(overrides.defaults ?? {}),
        ...extraDefaults,
      };

      /** @type {CellType} */
      const derived = {
        ...base,
        ...overrides,
        name: overrides.name,
        baseType: base.baseType ?? base.name,
        defaults: mergedDefaults,
      };
      map.set(derived.name, derived);
      return derived;
    },
  };

  for (let i = 0; i < builtins.length; i++) {
    registry.register(builtins[i]);
  }
  return registry;
}

/**
 * Resolves the effective CellType and merged options for a cell (column-typed OR per-row property grid).
 * @param {ColumnDef} column
 * @param {Record<string, any> | undefined} row
 * @param {TypeRegistry} registry
 * @returns {{ type: CellType, options: Record<string, any> }}
 */
export function resolveCellSchema(column, row, registry) {
  const useRowType =
    Boolean(row && typeof row.type === 'string') &&
    (Boolean(/** @type {any} */ (column).perRowType) || column.type === 'per-row');

  const typeName = useRowType && row ? row.type : column.type || 'text';
  const cellType = registry.get(typeName) ?? registry.get('text');
  if (!cellType) {
    throw new Error(`CellType "${typeName}" not registered and no "text" fallback available`);
  }

  /** @type {Record<string, any>} */
  const colInlineOpts = {};
  for (const [k, v] of Object.entries(column)) {
    if (
      k !== 'key' &&
      k !== 'label' &&
      k !== 'group' &&
      k !== 'type' &&
      k !== 'options' &&
      k !== 'getValue' &&
      k !== 'onAction' &&
      k !== 'draw' &&
      k !== 'renderDetail' &&
      k !== 'openPicker'
    ) {
      colInlineOpts[k] = v;
    }
  }

  /** @type {Record<string, any>} */
  const rowInlineOpts = {};
  if (useRowType && row) {
    for (const [k, v] of Object.entries(row)) {
      if (k !== 'key' && k !== 'id' && k !== 'label' && k !== 'type' && k !== 'value' && k !== 'options') {
        rowInlineOpts[k] = v;
      }
    }
  }

  const options = {
    ...(cellType.defaults ?? {}),
    ...colInlineOpts,
    ...(column.options ?? {}),
    ...(useRowType ? rowInlineOpts : {}),
    ...(useRowType && row?.options ? row.options : {}),
  };

  return { type: cellType, options };
}
