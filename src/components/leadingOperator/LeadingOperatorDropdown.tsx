import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  DEFAULT_OPERATOR_GLYPH,
  DEFAULT_OPERATOR_LABEL,
  LEADING_OPERATOR_REGISTRY,
  type LeadingOperatorKind,
} from '../../utils/mathGraphCore/leadingOperators';

export type LeadingOperatorSelection = 'none' | 'union';

interface MenuOption {
  id: 'none' | LeadingOperatorKind;
  glyph: string;
  label: string;
  hint: string;
  implemented: boolean;
}

const MENU_OPTIONS: readonly MenuOption[] = [
  {
    id: 'none',
    glyph: DEFAULT_OPERATOR_GLYPH,
    label: DEFAULT_OPERATOR_LABEL,
    hint: 'Plot the equation directly without an index loop',
    implemented: true,
  },
  ...LEADING_OPERATOR_REGISTRY.filter((m) => m.shownInMenu).map((m) => ({
    id: m.kind,
    glyph: m.glyph,
    label: m.label,
    hint: m.hint,
    implemented: m.implemented,
  })),
];

const ENABLED_INDICES = MENU_OPTIONS.reduce<number[]>((acc, opt, idx) => {
  if (opt.implemented) acc.push(idx);
  return acc;
}, []);

export interface LeadingOperatorDropdownProps {
  rowIndex: number;
  activeKind: LeadingOperatorSelection;
  disabled?: boolean;
  disabledTitle?: string;
  onSelect: (next: LeadingOperatorSelection) => void;
}

export const LeadingOperatorDropdown: React.FC<LeadingOperatorDropdownProps> = ({
  rowIndex,
  activeKind,
  disabled = false,
  disabledTitle = "Definitions can't have a leading operator",
  onSelect,
}) => {
  const [open, setOpen] = useState(false);
  const [focusedIdx, setFocusedIdx] = useState<number>(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const isUnion = activeKind === 'union';
  const currentGlyph = isUnion ? '⋃' : DEFAULT_OPERATOR_GLYPH;
  const currentLabel = isUnion ? 'Indexed union' : DEFAULT_OPERATOR_LABEL;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = optionRefs.current[focusedIdx];
    if (el) el.focus();
  }, [open, focusedIdx]);

  const openMenu = () => {
    if (disabled) return;
    const selectedIdx = MENU_OPTIONS.findIndex((o) => o.id === activeKind);
    setFocusedIdx(selectedIdx >= 0 && MENU_OPTIONS[selectedIdx].implemented ? selectedIdx : 0);
    setOpen(true);
  };

  const commitOption = (opt: MenuOption) => {
    if (!opt.implemented) return;
    if (opt.id === 'none' || opt.id === 'union') {
      onSelect(opt.id);
    }
    setOpen(false);
    buttonRef.current?.focus();
  };

  const moveFocus = (delta: 1 | -1) => {
    if (ENABLED_INDICES.length === 0) return;
    const pos = ENABLED_INDICES.indexOf(focusedIdx);
    const nextPos =
      pos < 0
        ? 0
        : (pos + delta + ENABLED_INDICES.length) % ENABLED_INDICES.length;
    setFocusedIdx(ENABLED_INDICES[nextPos]);
  };

  const handleButtonKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (open) {
        setOpen(false);
      } else {
        openMenu();
      }
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setFocusedIdx(ENABLED_INDICES[0] ?? 0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setFocusedIdx(ENABLED_INDICES[ENABLED_INDICES.length - 1] ?? 0);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={handleButtonKeyDown}
        aria-label={`Expression ${rowIndex + 1} leading operator: ${currentLabel}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={
          disabled
            ? disabledTitle
            : `${currentLabel} — click to choose leading operator (Alt+Shift+U for ⋃)`
        }
        className={`flex h-5 min-w-[1.65rem] items-center justify-center gap-0.5 rounded border px-1 font-mono text-[11px] leading-none transition outline-none focus-visible:ring-1 focus-visible:ring-cyan-400/80 ${
          disabled
            ? 'cursor-not-allowed border-slate-800/70 bg-slate-950/40 text-slate-600'
            : isUnion
              ? 'border-cyan-500/70 bg-cyan-950/50 text-cyan-200 hover:border-cyan-400 hover:bg-cyan-950/80'
              : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-600 hover:text-slate-200'
        }`}
      >
        <span aria-hidden="true" className="text-[11px] leading-none">
          {currentGlyph}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`h-2.5 w-2.5 shrink-0 opacity-70 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={`Leading operator options for expression ${rowIndex + 1}`}
          onKeyDown={handleListKeyDown}
          className="absolute top-full left-0 z-30 mt-1 w-56 rounded-md border border-slate-700/90 bg-slate-950/98 p-1 shadow-xl backdrop-blur-xs"
        >
          {MENU_OPTIONS.map((opt, idx) => {
            const selected = opt.id === activeKind;
            const isDisabled = !opt.implemented;
            return (
              <button
                key={opt.id}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                type="button"
                role="option"
                aria-selected={selected}
                aria-disabled={isDisabled}
                tabIndex={isDisabled ? -1 : focusedIdx === idx ? 0 : -1}
                onClick={() => commitOption(opt)}
                onMouseEnter={() => {
                  if (!isDisabled) setFocusedIdx(idx);
                }}
                className={`flex w-full items-start gap-2 rounded px-2 py-1.5 text-left transition outline-none ${
                  isDisabled
                    ? 'cursor-not-allowed text-slate-600'
                    : selected
                      ? 'bg-cyan-950/70 text-cyan-100 ring-1 ring-inset ring-cyan-500/40'
                      : 'text-slate-200 hover:bg-slate-800/80 focus:bg-slate-800/80'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center font-mono text-xs leading-none ${
                    isDisabled
                      ? 'text-slate-600'
                      : selected
                        ? 'text-cyan-300'
                        : 'text-slate-300'
                  }`}
                >
                  {opt.glyph}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center justify-between gap-2 text-[11px] font-medium leading-tight">
                    <span>{opt.label}</span>
                    {isDisabled && (
                      <span className="font-mono text-[9px] uppercase tracking-wider text-slate-500">
                        Soon
                      </span>
                    )}
                  </span>
                  <span className="text-[9.5px] leading-snug text-slate-400">
                    {opt.hint}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
