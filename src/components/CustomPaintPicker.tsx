import { useCallback, useEffect, useRef, useState } from 'react';
import {
  hexToHsv,
  hsvToHex,
  isValidHexColor,
  normalizeHexColor,
  type HsvColor,
} from '../game/color';

interface CustomPaintPickerProps {
  color: string;
  onChange: (hex: string) => void;
  compact?: boolean;
}

export function CustomPaintPicker({ color, onChange, compact = false }: CustomPaintPickerProps) {
  const normalized = normalizeHexColor(color);
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(normalized));
  const [hexDraft, setHexDraft] = useState<string>(normalized);
  const svBoxRef = useRef<HTMLDivElement | null>(null);
  const hueBarRef = useRef<HTMLDivElement | null>(null);
  const draggingSvRef = useRef(false);
  const draggingHueRef = useRef(false);

  // Sync external color edits without clobbering hue when saturation/value are at 0
  useEffect(() => {
    setHexDraft(normalized);
    setHsv((prev) => {
      if (hsvToHex(prev).toLowerCase() === normalized.toLowerCase()) return prev;
      const next = hexToHsv(normalized);
      return {
        h: next.s === 0 ? prev.h : next.h,
        s: next.s,
        v: next.v,
      };
    });
  }, [normalized]);

  const commitHsv = useCallback(
    (next: HsvColor) => {
      setHsv(next);
      const hex = hsvToHex(next);
      setHexDraft(hex);
      onChange(hex);
    },
    [onChange]
  );

  const updateSvFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const box = svBoxRef.current;
      if (!box) return;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
      commitHsv({ h: hsv.h, s, v });
    },
    [commitHsv, hsv.h]
  );

  const updateHueFromClient = useCallback(
    (clientX: number) => {
      const bar = hueBarRef.current;
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      commitHsv({ h: ratio * 360, s: hsv.s, v: hsv.v });
    },
    [commitHsv, hsv.s, hsv.v]
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (draggingSvRef.current) {
        updateSvFromClient(e.clientX, e.clientY);
      } else if (draggingHueRef.current) {
        updateHueFromClient(e.clientX);
      }
    };
    const handlePointerUp = () => {
      draggingSvRef.current = false;
      draggingHueRef.current = false;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [updateHueFromClient, updateSvFromClient]);

  const pureHueHex = hsvToHex({ h: hsv.h, s: 1, v: 1 });

  return (
    <div
      data-testid="custom-paint-picker"
      className={`rally-modal-enter rounded-xl border border-amber-200/20 bg-[#140d08]/95 p-3 shadow-[0_14px_34px_rgba(0,0,0,0.68)] backdrop-blur-md ${
        compact ? 'w-[228px]' : 'w-[248px]'
      }`}
    >
      {/* 2D Saturation / Brightness gradient box */}
      <div
        ref={svBoxRef}
        role="slider"
        aria-label="Paint saturation and brightness"
        aria-valuetext={`${Math.round(hsv.s * 100)}% saturation, ${Math.round(hsv.v * 100)}% brightness`}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          draggingSvRef.current = true;
          updateSvFromClient(e.clientX, e.clientY);
        }}
        className={`relative w-full cursor-crosshair touch-none overflow-hidden rounded-lg border border-white/15 ${
          compact ? 'h-28' : 'h-32'
        }`}
        style={{
          backgroundColor: pureHueHex,
          backgroundImage:
            'linear-gradient(to top, #000000, rgba(0,0,0,0)), linear-gradient(to right, #ffffff, rgba(255,255,255,0))',
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.75),0_2px_6px_rgba(0,0,0,0.65)]"
          style={{
            left: `${hsv.s * 100}%`,
            top: `${(1 - hsv.v) * 100}%`,
            backgroundColor: normalized,
          }}
        />
      </div>

      {/* Full-spectrum hue slider */}
      <div
        ref={hueBarRef}
        role="slider"
        aria-label="Paint hue spectrum"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        tabIndex={0}
        onPointerDown={(e) => {
          e.preventDefault();
          draggingHueRef.current = true;
          updateHueFromClient(e.clientX);
        }}
        className="relative mt-2.5 h-3.5 w-full cursor-pointer touch-none rounded-full border border-white/15"
        style={{
          background:
            'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
        }}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_4px_rgba(0,0,0,0.85)]"
          style={{
            left: `${(hsv.h / 360) * 100}%`,
            backgroundColor: pureHueHex,
          }}
        />
      </div>

      {/* Hex readout + editable input */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-6 w-6 shrink-0 rounded-md border border-white/25 shadow-inner"
            style={{ backgroundColor: normalized }}
            aria-hidden="true"
          />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-100/65">
            Hex
          </span>
        </div>
        <input
          type="text"
          aria-label="Custom paint hex color"
          value={hexDraft}
          maxLength={7}
          onChange={(e) => {
            const val = e.target.value;
            setHexDraft(val);
            if (isValidHexColor(val)) {
              const nextHex = normalizeHexColor(val);
              setHsv(hexToHsv(nextHex));
              onChange(nextHex);
            }
          }}
          onBlur={() => {
            setHexDraft(normalized);
          }}
          className="w-24 rounded-md border border-amber-300/35 bg-black/55 px-2 py-1 text-right font-mono text-xs font-semibold uppercase text-amber-50 outline-none focus:border-amber-400"
        />
      </div>
    </div>
  );
}
