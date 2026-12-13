import React, { useEffect, useRef, useState } from 'react';

export interface VirtualStickState {
  /** Left stick X: strafe left (-1) / right (+1). */
  moveX: number;
  /** Left stick Y: backward (-1) / forward (+1). */
  moveZ: number;
  /** Right stick X: turn left (-1) / right (+1). */
  lookYaw: number;
  /** Right stick Y: down (-1) / up (+1). */
  moveY: number;
}

interface SingleStickPadProps {
  label: string;
  axisHint: string;
  onVectorChange: (x: number, y: number) => void;
}

const MAX_OFFSET_PX = 34;

const SingleStickPad: React.FC<SingleStickPadProps> = ({ label, axisHint, onVectorChange }) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  useEffect(() => {
    return () => {
      onVectorChange(0, 0);
    };
  }, [onVectorChange]);

  const updateFromPointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const scale = dist > MAX_OFFSET_PX ? MAX_OFFSET_PX / dist : 1;
    const clampedX = dx * scale;
    const clampedY = dy * scale;
    setKnob({ x: clampedX, y: clampedY, active: true });
    // +Y up on stick means positive forward / lift
    onVectorChange(clampedX / MAX_OFFSET_PX, -clampedY / MAX_OFFSET_PX);
  };

  const resetStick = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0, active: false });
    onVectorChange(0, 0);
  };

  return (
    <div className="pointer-events-auto flex flex-col items-center gap-1 select-none">
      <div
        ref={padRef}
        role="application"
        aria-label={label}
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          pointerIdRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          e.preventDefault();
          updateFromPointer(e.clientX, e.clientY);
        }}
        onPointerUp={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }
          resetStick();
        }}
        onPointerCancel={(e) => {
          if (pointerIdRef.current !== e.pointerId) return;
          resetStick();
        }}
        className={`relative flex h-24 w-24 touch-none items-center justify-center rounded-full border bg-[var(--theme-panel)]/92 shadow-xl transition-colors ${
          knob.active ? 'border-cyan-400/90' : 'border-slate-700/90'
        }`}
      >
        {/* Subtle crosshair lines */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-1/2 h-px -translate-y-1/2 bg-slate-700/70"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-4 left-1/2 w-px -translate-x-1/2 bg-slate-700/70"
        />

        {/* Thumb knob */}
        <div
          style={{
            transform: `translate(${knob.x.toFixed(1)}px, ${knob.y.toFixed(1)}px)`,
          }}
          className={`flex h-10 w-10 items-center justify-center rounded-full border-2 shadow-md transition-colors ${
            knob.active
              ? 'border-cyan-300 bg-cyan-950/95'
              : 'border-slate-500 bg-[var(--theme-panel-alt)]'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-slate-200/80" />
        </div>
      </div>

      <span className="font-mono text-[9px] text-slate-300 bg-[var(--theme-panel)]/90 border border-slate-800 rounded px-1.5 py-0.5">
        {axisHint}
      </span>
    </div>
  );
};

export interface VirtualSticksProps {
  stickRef: React.MutableRefObject<VirtualStickState>;
}

/**
 * Dual touch flight sticks placed side-by-side in the bottom-right corner
 * (lifting above the bottom-left Dock on narrow viewports so they never overlap).
 */
export const VirtualSticks: React.FC<VirtualSticksProps> = ({ stickRef }) => {
  return (
    <div
      aria-label="Virtual touch flight sticks"
      className="pointer-events-none absolute bottom-20 right-4 z-20 flex items-end gap-3 md:bottom-4"
    >
      <SingleStickPad
        label="Move and strafe virtual stick"
        axisHint="Move / Strafe"
        onVectorChange={(x, y) => {
          stickRef.current.moveX = x;
          stickRef.current.moveZ = y;
        }}
      />
      <SingleStickPad
        label="Look yaw and vertical lift virtual stick"
        axisHint="Turn / Up-Down"
        onVectorChange={(x, y) => {
          stickRef.current.lookYaw = x;
          stickRef.current.moveY = y;
        }}
      />
    </div>
  );
};
