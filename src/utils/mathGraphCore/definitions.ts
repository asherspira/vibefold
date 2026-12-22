/**
 * Pure user-defined function and named-constant resolver for `mathGraphCore`.
 *
 * Detects definition rows (`f(x) = ...`, `g(x, y) = ...`, `a = 3`), checks for
 * reserved names, duplicates, and dependency cycles, sorts definitions
 * topologically, and builds a live-parameterized `GraphScope`.
 *
 * Intentionally zero React, DOM, Canvas, or application-specific imports.
 */

import type { EvalFunction, MathNode } from 'mathjs';

export interface GraphDefinition {
  name: string;
  params: readonly string[]; // [] for a named constant: a = 3
  body: string;
  dependsOn: readonly string[];
}

export interface GraphScope {
  constants: Readonly<Record<string, number>>;
  functions: Readonly<Record<string, (...args: number[]) => number>>;
}

export interface DefinitionHeader {
  name: string;
  params: string[];
  isFunction: boolean;
}

export interface DefinitionCandidate {
  rowId: string;
  name: string;
  params: string[];
  isFunction: boolean;
  body: string;
}

export interface DefinitionAstInfo {
  symbols: string[];
  calledFunctions: string[];
  usesX: boolean;
  usesY: boolean;
  unsupported: boolean;
}

export interface ResolveDefinitionsHelpers {
  parseExpr(src: string, params?: readonly string[]): { ast: MathNode | null; error: string | null };
  inspectAst(ast: MathNode): DefinitionAstInfo;
  isReservedName(name: string): boolean;
  builtinConstants: Readonly<Record<string, number>>;
  coerceReal(v: unknown): number;
  isNumericOrComplex(v: unknown): boolean;
  /** Optional compile-time AST validation (e.g. call arity across all branches). */
  validateAst?(ast: MathNode): string | null;
}

export interface ResolvedDefinitions {
  definitionsByRowId: Map<string, GraphDefinition>;
  rowDefNameByRowId: Map<string, string>;
  errorsByRowId: Map<string, string>;
  failedNames: Set<string>;
  definedNames: Set<string>;
  expandedSymbolsByName: Map<string, readonly string[]>;
  expandedSymbolsByRowId: Map<string, readonly string[]>;
  /** True when the definition reads outer `x` or `y` directly or through a dependency. */
  leaksOuterXYByName: Map<string, boolean>;
  /** Parameter counts for successfully compiled user-defined functions. */
  paramCountByName: Map<string, number>;
  scope: GraphScope;
  /** Evaluates all defined constants (including slider-dependent ones) for the current `vars` into `target`. */
  applyLiveScope(vars: Readonly<Record<string, number>>, target: Record<string, unknown>): void;
  /** Sets the active outer vars reference read by defined functions during evaluation. */
  setActiveVars(vars: Readonly<Record<string, number>>): void;
}

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const FN_HEADER_RE = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)$/;

/**
 * Inspects the LHS of an `=` relation to determine whether it is syntactically
 * a function definition header (`f(x)`, `g(x, y)`) or a single-identifier
 * assignment target (`a`, `pi`, `x`).
 *
 * Returns `null` if the LHS is a general expression (e.g. `x^2 + y^2`, `sin(x) + cos(y)`).
 */
export function detectDefinitionHeader(
  lhs: string
): DefinitionHeader | { error: string } | null {
  const trimmed = lhs.trim();
  if (!trimmed) return null;

  if (IDENT_RE.test(trimmed)) {
    return { name: trimmed, params: [], isFunction: false };
  }

  const fnMatch = FN_HEADER_RE.exec(trimmed);
  if (!fnMatch) return null;

  const name = fnMatch[1];
  const rawParams = fnMatch[2].trim();
  if (!rawParams) {
    return { error: `Function '${name}' requires at least one parameter` };
  }

  const parts = rawParams.split(',').map((p) => p.trim());
  for (let i = 0; i < parts.length; i++) {
    if (!IDENT_RE.test(parts[i])) {
      // Non-identifier argument such as `sin(2*x) = 0` or `f(x + 1) = 0` is an implicit equation, not a definition.
      return null;
    }
  }

  const seen = new Set<string>();
  for (let i = 0; i < parts.length; i++) {
    if (seen.has(parts[i])) {
      return { error: `Duplicate parameter '${parts[i]}' in '${name}'` };
    }
    seen.add(parts[i]);
  }

  return { name, params: parts, isFunction: true };
}

/**
 * Resolves all candidate definitions in a graph list:
 * - Rejects reserved names / built-ins (`"'x' is reserved"`)
 * - Rejects duplicate definitions on the second row (`"'f' is defined more than once"`)
 * - Detects dependency cycles with full path (`"Circular definition: a → b → a"`)
 * - Compiles definitions in topological order so earlier rows can call later rows
 * - Computes transitive free slider symbols for every definition
 */
export function resolveDefinitions(
  candidates: readonly DefinitionCandidate[],
  helpers: ResolveDefinitionsHelpers
): ResolvedDefinitions {
  const definitionsByRowId = new Map<string, GraphDefinition>();
  const rowDefNameByRowId = new Map<string, string>();
  const errorsByRowId = new Map<string, string>();
  const failedNames = new Set<string>();
  const definedNames = new Set<string>();
  const expandedSymbolsByName = new Map<string, readonly string[]>();
  const expandedSymbolsByRowId = new Map<string, readonly string[]>();
  const leaksOuterXYByName = new Map<string, boolean>();
  const paramCountByName = new Map<string, number>();

  interface ActiveDef {
    candidate: DefinitionCandidate;
    ast: MathNode;
    info: DefinitionAstInfo;
    paramSet: Set<string>;
    dependsOn: string[];
    directFreeSymbols: string[];
  }

  const activeByName = new Map<string, ActiveDef>();

  // Pass 1: Reserved-name check, duplicate check, and body parse
  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    rowDefNameByRowId.set(c.rowId, c.name);

    if (helpers.isReservedName(c.name)) {
      errorsByRowId.set(c.rowId, `'${c.name}' is reserved`);
      continue;
    }

    if (definedNames.has(c.name)) {
      errorsByRowId.set(c.rowId, `'${c.name}' is defined more than once`);
      continue;
    }

    definedNames.add(c.name);

    const parsed = helpers.parseExpr(c.body, c.params);
    if (parsed.error !== null || !parsed.ast) {
      errorsByRowId.set(c.rowId, parsed.error ?? 'Invalid expression');
      failedNames.add(c.name);
      continue;
    }

    const info = helpers.inspectAst(parsed.ast);
    if (info.unsupported) {
      errorsByRowId.set(c.rowId, 'Unsupported expression form');
      failedNames.add(c.name);
      continue;
    }

    if (helpers.validateAst) {
      const astError = helpers.validateAst(parsed.ast);
      if (astError !== null) {
        errorsByRowId.set(c.rowId, astError);
        failedNames.add(c.name);
        continue;
      }
    }

    const paramSet = new Set<string>(c.params);
    activeByName.set(c.name, {
      candidate: c,
      ast: parsed.ast,
      info,
      paramSet,
      dependsOn: [],
      directFreeSymbols: [],
    });
  }

  // Pass 2: Extract definition dependencies and direct free slider symbols
  for (const [name, def] of activeByName.entries()) {
    const depSet = new Set<string>();
    const freeSet = new Set<string>();

    for (let i = 0; i < def.info.symbols.length; i++) {
      const sym = def.info.symbols[i];
      if (def.paramSet.has(sym)) continue;
      if (definedNames.has(sym)) {
        depSet.add(sym);
      } else {
        freeSet.add(sym);
      }
    }

    for (let i = 0; i < def.info.calledFunctions.length; i++) {
      const fnName = def.info.calledFunctions[i];
      if (def.paramSet.has(fnName)) continue;
      if (definedNames.has(fnName)) {
        depSet.add(fnName);
      }
    }

    def.dependsOn = Array.from(depSet);
    def.directFreeSymbols = Array.from(freeSet).sort();

    definitionsByRowId.set(def.candidate.rowId, {
      name,
      params: def.candidate.params,
      body: def.candidate.body,
      dependsOn: def.dependsOn,
    });
  }

  // Pass 3: Cycle detection and topological sort
  const visitState = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const cycleNodes = new Map<string, string[]>();
  const topoOrder: string[] = [];

  const dfs = (name: string) => {
    const state = visitState.get(name) ?? 0;
    if (state === 2) return;
    if (state === 1) return;

    visitState.set(name, 1);
    stack.push(name);

    const def = activeByName.get(name);
    if (def) {
      for (let i = 0; i < def.dependsOn.length; i++) {
        const dep = def.dependsOn[i];
        if (!activeByName.has(dep)) continue;
        const depState = visitState.get(dep) ?? 0;
        if (depState === 1) {
          const startIdx = stack.indexOf(dep);
          const rawCycle = stack.slice(startIdx);
          for (let cIdx = 0; cIdx < rawCycle.length; cIdx++) {
            const member = rawCycle[cIdx];
            if (!cycleNodes.has(member)) {
              const rotated = [
                ...rawCycle.slice(cIdx),
                ...rawCycle.slice(0, cIdx),
                member,
              ];
              cycleNodes.set(member, rotated);
            }
          }
        } else if (depState === 0) {
          dfs(dep);
        }
      }
    }

    stack.pop();
    visitState.set(name, 2);
    topoOrder.push(name);
  };

  for (const name of activeByName.keys()) {
    if ((visitState.get(name) ?? 0) === 0) {
      dfs(name);
    }
  }

  for (const [name, cyclePath] of cycleNodes.entries()) {
    const def = activeByName.get(name);
    if (def) {
      errorsByRowId.set(def.candidate.rowId, `Circular definition: ${cyclePath.join(' → ')}`);
    }
    failedNames.add(name);
  }

  const leakVisit = new Set<string>();
  const definitionLeaksOuterXY = (name: string): boolean => {
    const cached = leaksOuterXYByName.get(name);
    if (cached !== undefined) return cached;
    if (leakVisit.has(name)) return false;
    const def = activeByName.get(name);
    if (!def) {
      leaksOuterXYByName.set(name, false);
      return false;
    }
    leakVisit.add(name);
    let leaks =
      (def.info.usesX && !def.paramSet.has('x')) ||
      (def.info.usesY && !def.paramSet.has('y'));
    if (!leaks) {
      for (let i = 0; i < def.dependsOn.length; i++) {
        if (definitionLeaksOuterXY(def.dependsOn[i])) {
          leaks = true;
          break;
        }
      }
    }
    leakVisit.delete(name);
    leaksOuterXYByName.set(name, leaks);
    return leaks;
  };

  for (const name of activeByName.keys()) {
    definitionLeaksOuterXY(name);
  }

  // Pass 4: Compile definitions in topological order into live-parameterized scope
  const activeVarsBox: { current: Readonly<Record<string, number>> } = { current: {} };
  const staticConstants: Record<string, number> = {};
  const liveFunctions: Record<string, (...args: number[]) => number> = {};
  const liveConstantEvaluators: {
    name: string;
    evalAt(vars: Readonly<Record<string, number>>, scopeObj: Record<string, unknown>): number;
  }[] = [];

  for (let t = 0; t < topoOrder.length; t++) {
    const name = topoOrder[t];
    if (failedNames.has(name)) continue;

    const def = activeByName.get(name);
    if (!def) continue;

    // Check whether any dependency failed
    let failedDep: string | null = null;
    for (let i = 0; i < def.dependsOn.length; i++) {
      if (failedNames.has(def.dependsOn[i])) {
        failedDep = def.dependsOn[i];
        break;
      }
    }
    if (failedDep !== null) {
      errorsByRowId.set(def.candidate.rowId, `'${failedDep}' is not available`);
      failedNames.add(name);
      continue;
    }

    // Compute transitive free slider symbols for this definition
    const expSet = new Set<string>(def.directFreeSymbols);
    for (let i = 0; i < def.dependsOn.length; i++) {
      const depSyms = expandedSymbolsByName.get(def.dependsOn[i]);
      if (depSyms) {
        for (let s = 0; s < depSyms.length; s++) {
          if (!def.paramSet.has(depSyms[s])) {
            expSet.add(depSyms[s]);
          }
        }
      }
    }
    const expandedSyms = Array.from(expSet).sort();

    let compiled: EvalFunction;
    try {
      compiled = def.ast.compile();
    } catch (err) {
      errorsByRowId.set(
        def.candidate.rowId,
        err instanceof Error ? err.message : 'Invalid expression'
      );
      failedNames.add(name);
      continue;
    }

    // Probe evaluation with already-compiled dependencies in scope
    const probeVars: Record<string, number> = { x: 1, y: 1 };
    for (let s = 0; s < expandedSyms.length; s++) {
      probeVars[expandedSyms[s]] = 1;
    }
    activeVarsBox.current = probeVars;

    const probeScope: Record<string, unknown> = {
      ...helpers.builtinConstants,
      ...staticConstants,
      ...liveFunctions,
      x: 1,
      y: 1,
    };
    for (let s = 0; s < expandedSyms.length; s++) {
      probeScope[expandedSyms[s]] = 1;
    }
    for (let c = 0; c < liveConstantEvaluators.length; c++) {
      const ce = liveConstantEvaluators[c];
      probeScope[ce.name] = ce.evalAt(probeVars, probeScope);
    }
    for (let p = 0; p < def.candidate.params.length; p++) {
      probeScope[def.candidate.params[p]] = 1;
    }

    let probeVal: unknown;
    try {
      probeVal = compiled.evaluate(probeScope);
      if (!helpers.isNumericOrComplex(probeVal)) {
        errorsByRowId.set(def.candidate.rowId, 'Expression must evaluate to a number');
        failedNames.add(name);
        continue;
      }
    } catch (err) {
      errorsByRowId.set(
        def.candidate.rowId,
        err instanceof Error ? err.message : 'Evaluation error'
      );
      failedNames.add(name);
      continue;
    }

    expandedSymbolsByName.set(name, expandedSyms);
    expandedSymbolsByRowId.set(def.candidate.rowId, expandedSyms);

    if (!def.candidate.isFunction) {
      // Named constant (e.g. a = 3, or slider-dependent b = 2 * a)
      if (expandedSyms.length === 0) {
        const val = helpers.coerceReal(probeVal);
        staticConstants[name] = val;
      } else {
        const constScope: Record<string, unknown> = {
          ...helpers.builtinConstants,
          ...staticConstants,
          ...liveFunctions,
        };
        const depNames = def.dependsOn;
        const evalAt = (
          vars: Readonly<Record<string, number>>,
          outerScope: Record<string, unknown>
        ): number => {
          for (let s = 0; s < expandedSyms.length; s++) {
            const sym = expandedSyms[s];
            const v = vars[sym];
            constScope[sym] = typeof v === 'number' ? v : 0;
          }
          for (let d = 0; d < depNames.length; d++) {
            const dep = depNames[d];
            if (dep in outerScope) {
              constScope[dep] = outerScope[dep];
            }
          }
          try {
            return helpers.coerceReal(compiled.evaluate(constScope));
          } catch {
            return NaN;
          }
        };
        liveConstantEvaluators.push({ name, evalAt });
        // Store default evaluation at 0-sliders in staticConstants snapshot
        staticConstants[name] = evalAt({}, { ...staticConstants, ...liveFunctions });
      }
    } else {
      // User-defined function f(p0, p1, ...)
      const params = def.candidate.params;
      const expectedCount = params.length;
      const depDynamicConsts = liveConstantEvaluators.filter((ce) =>
        def.dependsOn.includes(ce.name)
      );
      const fnScope: Record<string, unknown> = {
        ...helpers.builtinConstants,
        ...staticConstants,
        ...liveFunctions,
      };
      const usesOuterX = !def.paramSet.has('x');
      const usesOuterY = !def.paramSet.has('y');

      const fnImpl = (...rawArgs: unknown[]): number => {
        if (rawArgs.length !== expectedCount) {
          throw new Error(
            `${name} expects ${expectedCount} ${expectedCount === 1 ? 'argument' : 'arguments'}`
          );
        }
        const vars = activeVarsBox.current;
        if (usesOuterX) fnScope.x = vars.x ?? NaN;
        if (usesOuterY) fnScope.y = vars.y ?? NaN;
        for (let s = 0; s < expandedSyms.length; s++) {
          const sym = expandedSyms[s];
          const v = vars[sym];
          fnScope[sym] = typeof v === 'number' ? v : 0;
        }
        for (let c = 0; c < depDynamicConsts.length; c++) {
          const ce = depDynamicConsts[c];
          fnScope[ce.name] = ce.evalAt(vars, fnScope);
        }
        for (let p = 0; p < expectedCount; p++) {
          fnScope[params[p]] = helpers.coerceReal(rawArgs[p]);
        }
        try {
          return helpers.coerceReal(compiled.evaluate(fnScope));
        } catch {
          return NaN;
        }
      };

      liveFunctions[name] = fnImpl;
      paramCountByName.set(name, expectedCount);
    }
  }

  // Ensure every compiled function has access to all compiled functions/constants
  // (dependencies were already compiled before dependents, so fnScope already holds all deps).

  const applyLiveScope = (
    vars: Readonly<Record<string, number>>,
    target: Record<string, unknown>
  ): void => {
    for (const key in staticConstants) {
      target[key] = staticConstants[key];
    }
    for (const key in liveFunctions) {
      target[key] = liveFunctions[key];
    }
    for (let c = 0; c < liveConstantEvaluators.length; c++) {
      const ce = liveConstantEvaluators[c];
      target[ce.name] = ce.evalAt(vars, target);
    }
  };

  return {
    definitionsByRowId,
    rowDefNameByRowId,
    errorsByRowId,
    failedNames,
    definedNames,
    expandedSymbolsByName,
    expandedSymbolsByRowId,
    leaksOuterXYByName,
    paramCountByName,
    scope: {
      constants: staticConstants,
      functions: liveFunctions,
    },
    applyLiveScope,
    setActiveVars(vars: Readonly<Record<string, number>>) {
      activeVarsBox.current = vars;
    },
  };
}
