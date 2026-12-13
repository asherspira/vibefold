import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Code2,
  Download,
  ListTree,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { JsonEditor, type JsonData, type Theme } from 'json-edit-react';
import 'json-edit-react/style.css';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import {
  bracketMatching,
  defaultHighlightStyle,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import { json as jsonLang, jsonParseLinter } from '@codemirror/lang-json';
import { lintGutter, linter } from '@codemirror/lint';
import { HighlightStyle } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { copyJsonToClipboard, readJsonFromClipboard } from '../../utils/sceneExportJson';

export interface SceneJsonEditorModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  accent?: 'fuchsia' | 'cyan';
  /** Returns the current live scene serialized as formatted JSON. */
  getLiveSceneJson: () => string;
  /** Dry-run validator returning an error message string if invalid, or null if valid. */
  validateJson: (json: string) => string | null;
  /** Applies the validated JSON string to the live scene. Throws on invalid JSON/schema. */
  onApplyJson: (json: string) => void;
  /** Downloads a JSON string with the scene's filename prefix. */
  onDownloadJson: (json: string) => void;
}

const TREE_DARK_THEME: Theme = {
  displayName: 'Wormhole Dark',
  styles: {
    container: {
      backgroundColor: 'transparent',
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
      fontSize: '12.5px',
      color: '#e2e8f0',
    },
    collection: {
      backgroundColor: 'rgba(15, 23, 42, 0.45)',
      borderRadius: '6px',
    },
    collectionInner: {
      borderLeft: '1px solid rgba(51, 65, 85, 0.7)',
    },
    property: '#93c5fd',
    bracket: '#64748b',
    itemCount: '#94a3b8',
    string: '#86efac',
    number: '#fcd34d',
    boolean: '#f0abfc',
    null: '#fb7185',
    input: {
      color: '#f8fafc',
      backgroundColor: '#0f172a',
      border: '1px solid #475569',
      borderRadius: '4px',
      padding: '2px 6px',
    },
    inputHighlight: 'rgba(56, 189, 248, 0.25)',
    error: '#fda4af',
    iconCollection: '#94a3b8',
    iconEdit: '#38bdf8',
    iconDelete: '#fb7185',
    iconAdd: '#4ade80',
    iconCopy: '#c084fc',
    iconOk: '#4ade80',
    iconCancel: '#fb7185',
  },
};

const CODEMIRROR_HIGHLIGHT = HighlightStyle.define([
  { tag: tags.propertyName, color: '#93c5fd' },
  { tag: tags.string, color: '#86efac' },
  { tag: tags.number, color: '#fcd34d' },
  { tag: tags.bool, color: '#f0abfc' },
  { tag: tags.null, color: '#fb7185' },
  { tag: tags.punctuation, color: '#94a3b8' },
  { tag: tags.brace, color: '#cbd5e1' },
  { tag: tags.squareBracket, color: '#cbd5e1' },
  { tag: tags.invalid, color: '#fda4af', textDecoration: 'underline wavy #f43f5e' },
]);

const CODEMIRROR_DARK_THEME = EditorView.theme(
  {
    '&': {
      backgroundColor: '#020617',
      color: '#e2e8f0',
      fontSize: '12.5px',
      height: '100%',
    },
    '.cm-scroller': {
      overflow: 'auto',
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
      lineHeight: '1.5',
    },
    '.cm-content': {
      caretColor: '#e879f9',
      padding: '10px 0',
    },
    '.cm-gutters': {
      backgroundColor: '#0f172a',
      color: '#64748b',
      borderRight: '1px solid #1e293b',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(30, 41, 59, 0.45)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'rgba(30, 41, 59, 0.75)',
      color: '#e2e8f0',
    },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(192, 132, 252, 0.25)',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(56, 189, 248, 0.22)',
      outline: '1px solid rgba(56, 189, 248, 0.5)',
    },
    '.cm-foldPlaceholder': {
      backgroundColor: '#1e293b',
      border: '1px solid #334155',
      color: '#94a3b8',
      borderRadius: '4px',
      padding: '0 4px',
    },
    '.cm-tooltip': {
      backgroundColor: '#0f172a',
      border: '1px solid #334155',
      color: '#f1f5f9',
    },
    '.cm-diagnostic-error': {
      borderLeft: '3px solid #f43f5e',
    },
  },
  { dark: true }
);

export const SceneJsonEditorModal: React.FC<SceneJsonEditorModalProps> = ({
  open,
  onClose,
  title,
  subtitle,
  accent = 'fuchsia',
  getLiveSceneJson,
  validateJson,
  onApplyJson,
  onDownloadJson,
}) => {
  const [editorMode, setEditorMode] = useState<'tree' | 'code'>('tree');
  const [textValue, setTextValue] = useState<string>('');
  const [treeSearch, setTreeSearch] = useState<string>('');
  const [treeCollapseLevel, setTreeCollapseLevel] = useState<number>(2);
  const [treeRevision, setTreeRevision] = useState<number>(0);
  const [dirty, setDirty] = useState<boolean>(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cmHostRef = useRef<HTMLDivElement>(null);
  const cmViewRef = useRef<EditorView | null>(null);
  const suppressCmChangeRef = useRef<boolean>(false);
  const latestGetLiveRef = useRef(getLiveSceneJson);
  latestGetLiveRef.current = getLiveSceneJson;

  // Populate fresh live scene JSON whenever the modal opens
  useEffect(() => {
    if (!open) return;
    const live = latestGetLiveRef.current();
    setTextValue(live);
    setDirty(false);
    setNotice(null);
    setTreeSearch('');
    setTreeRevision((r) => r + 1);
  }, [open]);

  // Auto-clear success notifications after a brief flash
  useEffect(() => {
    if (!notice || notice.kind !== 'success') return;
    const timer = window.setTimeout(() => setNotice(null), 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Close on Escape when not focused inside a nested input
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  // Parse JSON for Tree view & live validation
  const parsedState = useMemo(() => {
    if (!textValue.trim()) {
      return {
        data: null as JsonData | null,
        syntaxError: 'JSON is empty.',
        schemaError: null as string | null,
      };
    }
    try {
      const data = JSON.parse(textValue) as JsonData;
      const schemaError = validateJson(textValue);
      return { data, syntaxError: null as string | null, schemaError };
    } catch (err) {
      return {
        data: null as JsonData | null,
        syntaxError: err instanceof Error ? err.message : 'Invalid JSON syntax.',
        schemaError: null as string | null,
      };
    }
  }, [textValue, validateJson]);

  const activeError = parsedState.syntaxError ?? parsedState.schemaError;
  const isValid = activeError === null && parsedState.data !== null;

  // Mount & synchronize CodeMirror 6 when in Code mode
  useEffect(() => {
    if (!open || editorMode !== 'code') {
      if (cmViewRef.current) {
        cmViewRef.current.destroy();
        cmViewRef.current = null;
      }
      return;
    }
    const host = cmHostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: textValue,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        foldGutter(),
        indentOnInput(),
        bracketMatching(),
        highlightSelectionMatches(),
        jsonLang(),
        linter(jsonParseLinter()),
        lintGutter(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        syntaxHighlighting(CODEMIRROR_HIGHLIGHT),
        CODEMIRROR_DARK_THEME,
        keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !suppressCmChangeRef.current) {
            setTextValue(update.state.doc.toString());
            setDirty(true);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    cmViewRef.current = view;

    return () => {
      view.destroy();
      cmViewRef.current = null;
    };
    // Mount once per modal open + code-tab switch; external updates sync via effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editorMode]);

  // Keep CodeMirror document in sync when textValue changes externally (Paste, Upload, Format, Reset)
  useEffect(() => {
    const view = cmViewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === textValue) return;
    suppressCmChangeRef.current = true;
    view.dispatch({
      changes: { from: 0, to: current.length, insert: textValue },
    });
    suppressCmChangeRef.current = false;
  }, [textValue]);

  if (!open) return null;

  const isCyan = accent === 'cyan';
  const accentBorder = isCyan ? 'border-cyan-500/45' : 'border-fuchsia-500/45';
  const accentActiveTab = isCyan
    ? 'border-cyan-400 bg-cyan-950/90 text-cyan-100'
    : 'border-fuchsia-400 bg-fuchsia-950/90 text-fuchsia-100';
  const accentPrimaryBtn = isCyan
    ? 'border-cyan-400/80 bg-cyan-950/90 text-cyan-50 hover:border-cyan-300 hover:bg-cyan-900/90'
    : 'border-fuchsia-400/80 bg-fuchsia-950/90 text-fuchsia-50 hover:border-fuchsia-300 hover:bg-fuchsia-900/90';
  const accentIcon = isCyan ? 'text-cyan-300' : 'text-fuchsia-300';

  const handleTreeDataChange = (nextData: JsonData) => {
    try {
      const formatted = JSON.stringify(nextData, null, 2);
      setTextValue(formatted);
      setDirty(true);
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to serialize edited JSON.',
      });
    }
  };

  const handleFormatCode = () => {
    if (parsedState.data === null) return;
    setTextValue(JSON.stringify(parsedState.data, null, 2));
    setNotice({ kind: 'success', text: 'Formatted JSON.' });
  };

  const handleCopy = async () => {
    try {
      await copyJsonToClipboard(textValue);
      setNotice({ kind: 'success', text: 'Copied JSON to clipboard.' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to copy to clipboard.',
      });
    }
  };

  const handlePaste = async () => {
    try {
      const pasted = await readJsonFromClipboard();
      // Pretty-format if valid JSON, otherwise load raw into Code view so user can fix it
      try {
        const parsed = JSON.parse(pasted);
        setTextValue(JSON.stringify(parsed, null, 2));
        setTreeRevision((r) => r + 1);
      } catch {
        setTextValue(pasted);
        setEditorMode('code');
      }
      setDirty(true);
      setNotice({ kind: 'success', text: 'Pasted JSON from clipboard. Tap Apply to load it.' });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to read clipboard.',
      });
    }
  };

  const handleUploadFile = async (file: File) => {
    try {
      const rawText = await file.text();
      try {
        const parsed = JSON.parse(rawText);
        setTextValue(JSON.stringify(parsed, null, 2));
        setTreeRevision((r) => r + 1);
      } catch {
        setTextValue(rawText);
        setEditorMode('code');
      }
      setDirty(true);
      setNotice({ kind: 'success', text: `Loaded ${file.name}. Tap Apply to update scene.` });
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to read JSON file.',
      });
    }
  };

  const handleSyncFromLive = () => {
    const live = getLiveSceneJson();
    setTextValue(live);
    setDirty(false);
    setTreeRevision((r) => r + 1);
    setNotice({ kind: 'success', text: 'Synced with current live scene.' });
  };

  const handleApply = (closeAfter: boolean) => {
    if (!isValid) return;
    try {
      onApplyJson(textValue);
      setDirty(false);
      if (closeAfter) {
        onClose();
      } else {
        setNotice({ kind: 'success', text: 'Applied JSON to live scene.' });
      }
    } catch (err) {
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to apply scene JSON.',
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(e) => e.stopPropagation()}
      onKeyUp={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex h-[min(90dvh,780px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border ${accentBorder} bg-[var(--theme-panel)] text-slate-100 shadow-2xl`}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3.5 py-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Code2 className={`h-4 w-4 shrink-0 ${accentIcon}`} />
              <h2 className="truncate text-sm font-semibold text-slate-100">{title}</h2>
              {dirty && (
                <span className="rounded border border-amber-400/40 bg-amber-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                  Unsaved edits
                </span>
              )}
            </div>
            {subtitle && (
              <p className="mt-0.5 truncate text-[11px] text-slate-400">{subtitle}</p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {/* Mode Switcher: Tree vs Code */}
            <div
              role="tablist"
              aria-label="JSON editor mode"
              className="flex rounded-lg border border-slate-800 bg-slate-950/90 p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={editorMode === 'tree'}
                disabled={parsedState.data === null}
                onClick={() => setEditorMode('tree')}
                title={
                  parsedState.data === null
                    ? 'Fix JSON syntax error in Code view before switching to Tree view'
                    : 'Touch-friendly collapsible Tree editor'
                }
                className={`flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-40 ${
                  editorMode === 'tree'
                    ? accentActiveTab
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                <ListTree className="h-3.5 w-3.5" />
                <span>Tree</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={editorMode === 'code'}
                onClick={() => setEditorMode('code')}
                title="Raw JSON code editor with syntax highlighting, folding, and live linting"
                className={`flex min-h-[32px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                  editorMode === 'code'
                    ? accentActiveTab
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                <Code2 className="h-3.5 w-3.5" />
                <span>Code</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close JSON editor"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-800 bg-slate-900 text-slate-400 transition hover:border-slate-600 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Toolbar: Clipboard, File I/O, Search / Format */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/50 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handlePaste()}
              className="flex min-h-[32px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              title="Paste JSON directly from clipboard"
            >
              <ClipboardPaste className={`h-3.5 w-3.5 ${accentIcon}`} />
              <span>Paste</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy()}
              className="flex min-h-[32px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              title="Copy JSON to clipboard"
            >
              <ClipboardCopy className={`h-3.5 w-3.5 ${accentIcon}`} />
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[32px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              title="Upload a JSON file into the editor"
            >
              <Upload className={`h-3.5 w-3.5 ${accentIcon}`} />
              <span>Upload</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleUploadFile(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => onDownloadJson(textValue)}
              className="flex min-h-[32px] items-center gap-1.5 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
              title="Download current JSON as a file"
            >
              <Download className={`h-3.5 w-3.5 ${accentIcon}`} />
              <span>Download</span>
            </button>

            <button
              type="button"
              onClick={handleSyncFromLive}
              className="flex min-h-[32px] items-center gap-1.5 rounded border border-slate-800 bg-slate-900/80 px-2.5 py-1 text-[11px] font-medium text-slate-400 transition hover:border-slate-600 hover:text-slate-100"
              title="Reload live scene JSON (discard unapplied edits)"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Reload Live</span>
            </button>
          </div>

          {editorMode === 'tree' ? (
            <div className="flex items-center gap-1.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  type="text"
                  value={treeSearch}
                  onChange={(e) => setTreeSearch(e.target.value)}
                  placeholder="Filter keys or values…"
                  className="h-8 w-44 rounded border border-slate-700 bg-slate-900 pl-7 pr-2 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-slate-500 focus:outline-none sm:w-52"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setTreeCollapseLevel((prev) => (prev <= 2 ? 6 : 2));
                  setTreeRevision((r) => r + 1);
                }}
                className="flex h-8 items-center rounded border border-slate-700 bg-slate-900 px-2 text-[10.5px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
              >
                {treeCollapseLevel <= 2 ? 'Expand' : 'Compact'}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={parsedState.data === null}
              onClick={handleFormatCode}
              className="flex h-8 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 text-[11px] font-medium text-slate-200 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              <span>Format</span>
            </button>
          )}
        </div>

        {/* Notice Banner */}
        {notice && (
          <div
            className={`flex items-center justify-between gap-2 border-b px-3.5 py-1.5 text-[11px] ${
              notice.kind === 'error'
                ? 'border-rose-500/40 bg-rose-950/75 text-rose-100'
                : 'border-emerald-500/40 bg-emerald-950/65 text-emerald-100'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {notice.kind === 'error' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-300" />
              ) : (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
              )}
              <span>{notice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="shrink-0 opacity-75 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Editor Surface */}
        <div className="min-h-0 flex-1 overflow-hidden bg-slate-950">
          {editorMode === 'tree' && parsedState.data !== null ? (
            <div className="h-full overflow-auto p-3">
              <JsonEditor
                key={treeRevision}
                data={parsedState.data}
                setData={handleTreeDataChange}
                rootName="scene"
                theme={TREE_DARK_THEME}
                collapse={treeCollapseLevel}
                searchText={treeSearch}
                searchFilter="all"
                showCollectionCount="when-collapsed"
                minWidth="100%"
                maxWidth="100%"
                indent={2}
                allowEdit={({ path }) =>
                  !(path.length >= 1 && (path[0] === 'schema' || path[0] === 'version'))
                }
                allowDelete={({ path }) =>
                  !(path.length === 0 || path[0] === 'schema' || path[0] === 'version')
                }
              />
            </div>
          ) : (
            <div ref={cmHostRef} className="h-full w-full" />
          )}
        </div>

        {/* Footer: Validation Status & Apply Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-[var(--theme-panel)] px-3.5 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[11px]">
            {isValid ? (
              <>
                <Check className="h-4 w-4 shrink-0 text-emerald-400" />
                <span className="truncate text-emerald-200">
                  Valid scene JSON — ready to apply
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                <span className="truncate text-rose-200">{activeError}</span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[36px] items-center rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 transition hover:border-slate-500 hover:text-white"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!isValid}
              onClick={() => handleApply(false)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-100 transition hover:border-slate-400 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>Apply</span>
            </button>
            <button
              type="button"
              disabled={!isValid}
              onClick={() => handleApply(true)}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${accentPrimaryBtn}`}
            >
              <Check className="h-3.5 w-3.5" />
              <span>Apply &amp; Close</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
