import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Check,
  Copy,
  Flame,
  FolderPlus,
  Navigation,
  Pause,
  Radio,
  Shield,
  SkipBack,
  SkipForward,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { rcutRadio } from '../game/audio';
import { DJ_STYLE_OPTIONS, type RadioStateSnapshot } from '../game/radioBridge';
import type { CameraMode, HudSnapshot } from '../game/types';
import { Minimap } from './Minimap';

interface OtherPlayerMapData {
  id: string;
  username: string;
  x: number;
  z: number;
}

interface HudOverlayProps {
  hud: HudSnapshot;
  isMobile: boolean;
  multiplayerInfo?: { isHost: boolean; roomCode: string; playerCount: number } | null;
  otherPlayers?: OtherPlayerMapData[];
  onPause: () => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onToggleAutoSteer?: () => void;
  onTouchControl: (steer: number, boost: boolean, accelerate: boolean, brake: boolean) => void;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  close: 'Close',
  hood: 'Hood',
  cockpit: 'Cockpit',
};

const CALLOUT_COLORS = {
  amber: 'text-amber-300',
  sky: 'text-sky-300',
  emerald: 'text-emerald-300',
  red: 'text-red-300',
};

export function HudOverlay({
  hud,
  isMobile,
  multiplayerInfo,
  otherPlayers = [],
  onPause,
  onToggleMute,
  onCycleCamera,
  onToggleAutoSteer,
  onTouchControl,
}: HudOverlayProps) {
  const [copied, setCopied] = useState(false);
  const [isMapEnlarged, setIsMapEnlarged] = useState(false);
  const [radio, setRadio] = useState<RadioStateSnapshot>(() => rcutRadio.getSnapshot());
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pressedState, setPressedState] = useState({
    left: false,
    right: false,
    accelerate: false,
    brake: false,
    boost: false,
  });

  const touchStateRef = useRef({
    left: false,
    right: false,
    accelerate: false,
    brake: false,
    boost: false,
  });

  const emitTouch = () => {
    const s = touchStateRef.current;
    const steer = (s.right ? 1 : 0) - (s.left ? 1 : 0);
    onTouchControl(steer, s.boost, s.accelerate, s.brake);
  };

  const setControlKey = (
    key: 'left' | 'right' | 'accelerate' | 'brake' | 'boost',
    active: boolean
  ) => {
    if (touchStateRef.current[key] === active) return;
    touchStateRef.current[key] = active;
    setPressedState({ ...touchStateRef.current });
    emitTouch();
  };

  useEffect(() => {
    rcutRadio.initPlatformScan();
    return rcutRadio.subscribe(setRadio);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (hud.phase !== 'playing') return;
      if (e.code !== 'KeyR' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      rcutRadio.toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hud.phase]);

  useEffect(() => {
    return () => {
      touchStateRef.current = {
        left: false,
        right: false,
        accelerate: false,
        brake: false,
        boost: false,
      };
      onTouchControl(0, false, false, false);
    };
  }, [onTouchControl]);

  const handleCopyCode = () => {
    if (!multiplayerInfo?.roomCode) return;
    try {
      const result = navigator.clipboard?.writeText(multiplayerInfo.roomCode);
      if (result && typeof result.catch === 'function') {
        result.catch(() => {});
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {}
  };

  const handleLoadMp3Click = () => {
    fileInputRef.current?.click();
  };

  const handleMp3Change = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      rcutRadio.loadPickerFiles(e.target.files);
    }
    e.target.value = '';
  };

  return (
    <>
      {hud.gameMode === 'free-roam' && (
        <Minimap
          playerX={hud.playerWorldX}
          playerZ={hud.playerWorldZ}
          playerYaw={hud.playerYaw}
          otherPlayers={otherPlayers}
          isMobile={isMobile}
          isEnlarged={isMapEnlarged}
          onToggleEnlarge={() => setIsMapEnlarged((prev) => !prev)}
        />
      )}
      <div className="safe-hud-pad pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
        {/* Top Row: Score/Distance left (spacer in Free Roam for Minimap), Actions right */}
        <div className="flex items-start justify-between gap-2 sm:gap-4">
          {hud.gameMode === 'free-roam' ? (
            <div className="h-[clamp(5.75rem,18dvh,9rem)] w-[clamp(5.75rem,18dvh,9rem)] shrink-0" aria-hidden="true" />
          ) : hud.gameMode === 'mountain-pass' ? (
            <div className="flex flex-col items-start gap-1.5">
              <div
                className="rounded-xl border px-3.5 py-2 sm:px-4 sm:py-2.5"
                style={{
                  backgroundColor: 'rgba(18, 12, 8, 0.72)',
                  borderColor: 'rgba(186, 230, 253, 0.24)',
                }}
              >
                <div className="text-[11px] font-medium tracking-wide text-sky-200/80">
                  Distance Driven
                </div>
                <div className="font-display tabular-nums text-xl font-bold leading-none text-amber-50 sm:text-3xl">
                  {(hud.distance / 1000).toFixed(2)}
                  <span className="ml-1.5 text-xs font-medium text-sky-200/75">km</span>
                </div>
              </div>
              {hud.autoSteer && (
                <div
                  data-testid="autosteer-hud-badge"
                  className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-100 shadow-md"
                  style={{
                    backgroundColor: 'rgba(14, 116, 144, 0.72)',
                    borderColor: 'rgba(125, 211, 252, 0.7)',
                  }}
                >
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-200" aria-hidden="true" />
                  <Navigation className="h-3 w-3 text-sky-200" />
                  <span>Auto-Steer On</span>
                </div>
              )}
            </div>
          ) : (
            <div
              className="rounded-xl border px-3.5 py-2 sm:px-4 sm:py-2.5"
              style={{
                backgroundColor: 'rgba(18, 12, 8, 0.72)',
                borderColor: 'rgba(255, 224, 184, 0.18)',
              }}
            >
              <div className="flex items-baseline gap-3 sm:gap-4">
                <div>
                  <div className="text-[11px] font-medium tracking-wide text-amber-200/75">Distance</div>
                  <div className="font-display tabular-nums text-xl font-bold leading-none text-amber-50 sm:text-3xl">
                    {hud.distance.toLocaleString()}
                    <span className="ml-1 text-xs font-medium text-amber-200/70">m</span>
                  </div>
                </div>
                <div className="h-7 w-px bg-amber-100/15" />
                <div>
                  <div className="text-[11px] font-medium tracking-wide text-amber-200/75">Score</div>
                  <div className="font-display tabular-nums text-xl font-bold leading-none text-amber-400 sm:text-3xl">
                    {hud.score.toLocaleString()}
                  </div>
                </div>
                {hud.combo > 1 && (
                  <>
                    <div className="h-7 w-px bg-amber-100/15" />
                    <div>
                      <div className="text-[11px] font-medium tracking-wide text-amber-200/75">Combo</div>
                      <div className="font-display tabular-nums text-lg font-bold leading-none text-sky-300 sm:text-xl">
                        x{hud.combo}
                      </div>
                    </div>
                  </>
                )}
              </div>
              {hud.combo > 1 && (
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full bg-sky-400 transition-[width] duration-100"
                    style={{ width: `${Math.round(hud.comboTimer * 100)}%` }}
                  />
                </div>
              )}
            </div>
          )}

        {/* Active Multiplayer Room Badge with Copy Code Button (PC & Mobile) */}
        {multiplayerInfo && (
          <div
            data-testid="multiplayer-room-hud"
            className={`pointer-events-auto flex items-center rounded-xl border shadow-[0_6px_20px_rgba(0,0,0,0.55)] ${
              isMobile
                ? 'gap-1.5 px-2.5 py-1.5'
                : 'gap-2.5 px-3 py-1.5 md:gap-3 md:px-3.5 md:py-2'
            }`}
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.88)',
              borderColor: 'rgba(255, 224, 184, 0.28)',
            }}
          >
            <div className="flex items-center gap-1.5 sm:gap-2">
              <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
              {!isMobile && (
                <span className="hidden text-[11px] font-bold uppercase tracking-wider text-amber-200/80 md:inline">
                  Room:
                </span>
              )}
              <span className="font-mono text-xs font-extrabold tracking-widest text-amber-300 sm:text-sm md:text-base">
                {multiplayerInfo.roomCode}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCopyCode}
              aria-label="Copy room code"
              title="Copy Room Code"
              className="flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/20 px-2 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/35 active:scale-95 transition-all sm:gap-1.5 sm:px-2.5 sm:text-xs"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400 sm:h-3.5 sm:w-3.5" />
                  <span className="text-emerald-300">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3 text-amber-300 sm:h-3.5 sm:w-3.5" />
                  <span>{isMobile ? 'Copy' : 'Copy Code'}</span>
                </>
              )}
            </button>

            <div className="h-4 w-px bg-amber-100/20" />

            <div className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-amber-100/85 sm:gap-1.5 sm:text-xs">
              <Users className="h-3 w-3 text-amber-400 sm:h-3.5 sm:w-3.5" />
              <span className="tabular-nums">
                {isMobile
                  ? `${multiplayerInfo.playerCount}P`
                  : `${multiplayerInfo.playerCount} ${multiplayerInfo.playerCount === 1 ? 'Player' : 'Players'}`}
              </span>
            </div>
          </div>
        )}

        {/* Top-Right: Camera (on mobile), Mute & Pause */}
        <div className="pointer-events-auto flex items-center gap-2">
          {isMobile && (
            <button
              type="button"
              onClick={onCycleCamera}
              aria-label={`Switch camera (${CAMERA_LABELS[hud.cameraMode]})`}
              title="Switch camera"
              className="flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold text-amber-50 transition-colors hover:border-amber-300/60 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0"
              style={{
                backgroundColor: 'rgba(18, 12, 8, 0.72)',
                borderColor: 'rgba(255, 224, 184, 0.18)',
              }}
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{CAMERA_LABELS[hud.cameraMode]}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            title={hud.muted ? 'Unmute (M)' : 'Mute (M)'}
            className="flex h-10 w-10 items-center justify-center rounded-xl border text-amber-50 transition-colors hover:border-amber-300/60 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:w-11"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.72)',
              borderColor: 'rgba(255, 224, 184, 0.18)',
            }}
          >
            {hud.muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Pause game"
            title="Pause (Esc or P)"
            className="flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold text-amber-50 transition-colors hover:border-amber-300/60 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0 sm:h-11 sm:px-4"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.72)',
              borderColor: 'rgba(255, 224, 184, 0.18)',
            }}
          >
            <Pause className="h-4 w-4" />
            <span>Pause</span>
          </button>
        </div>
      </div>

      {/* Transient Event Callout (upper-center, never obscures buggy) */}
      {hud.callout && (
        <div
          key={hud.callout.id}
          className="pointer-events-none absolute top-20 left-1/2 -translate-x-1/2 text-center"
        >
          <div
            className={`font-display text-lg font-bold tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.75)] sm:text-2xl ${CALLOUT_COLORS[hud.callout.tone]}`}
          >
            {hud.callout.label}
          </div>
          <div className="font-display tabular-nums text-xs font-semibold text-amber-50 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] sm:text-sm">
            {hud.callout.points}
          </div>
        </div>
      )}

      {/* Bottom Row: Mobile-Only Touch Pads (Left/Right bottom-left; Accel/Brake/Nitrous bottom-right) + Telemetry Dock */}
      <div className="relative flex items-end justify-center">
        {isMobile && (
          <div
            data-testid="mobile-touch-controls"
            className="safe-touch-pad pointer-events-none fixed inset-x-0 bottom-0 z-20 flex items-end justify-between"
          >
            {/* Bottom-Left: Steering Controls */}
            <div className="pointer-events-auto flex items-center gap-1.5 touch-none select-none sm:gap-2">
              <button
                type="button"
                aria-label="Steer left"
                data-testid="touch-steer-left"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setControlKey('left', true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  setControlKey('left', false);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setControlKey('left', false);
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  setControlKey('left', false);
                }}
                className="touch-pedal-btn flex touch-none select-none flex-col items-center justify-center rounded-2xl border backdrop-blur-xs transition-transform active:scale-95"
                style={{
                  backgroundColor: pressedState.left
                    ? 'rgba(245, 158, 11, 0.36)'
                    : 'rgba(18, 12, 8, 0.52)',
                  borderColor: pressedState.left
                    ? 'rgba(251, 191, 36, 0.85)'
                    : 'rgba(255, 224, 184, 0.28)',
                }}
              >
                <ArrowLeft className="h-6 w-6 text-amber-100" />
                <span className="mt-0.5 text-[9px] font-bold tracking-wider text-amber-100/75 uppercase">
                  Left
                </span>
              </button>

              <button
                type="button"
                aria-label="Steer right"
                data-testid="touch-steer-right"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setControlKey('right', true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  setControlKey('right', false);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setControlKey('right', false);
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  setControlKey('right', false);
                }}
                className="touch-pedal-btn flex touch-none select-none flex-col items-center justify-center rounded-2xl border backdrop-blur-xs transition-transform active:scale-95"
                style={{
                  backgroundColor: pressedState.right
                    ? 'rgba(245, 158, 11, 0.36)'
                    : 'rgba(18, 12, 8, 0.52)',
                  borderColor: pressedState.right
                    ? 'rgba(251, 191, 36, 0.85)'
                    : 'rgba(255, 224, 184, 0.28)',
                }}
              >
                <ArrowRight className="h-6 w-6 text-amber-100" />
                <span className="mt-0.5 text-[9px] font-bold tracking-wider text-amber-100/75 uppercase">
                  Right
                </span>
              </button>
            </div>

            {/* Bottom-Right: Brake/Reverse, Accelerate & Nitrous Boost */}
            <div className="pointer-events-auto flex items-end gap-1.5 touch-none select-none sm:gap-2">
              <button
                type="button"
                aria-label="Brake or Reverse"
                data-testid="touch-brake"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setControlKey('brake', true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  setControlKey('brake', false);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setControlKey('brake', false);
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  setControlKey('brake', false);
                }}
                className="touch-pedal-btn flex touch-none select-none flex-col items-center justify-center rounded-2xl border backdrop-blur-xs transition-transform active:scale-95"
                style={{
                  backgroundColor: pressedState.brake
                    ? 'rgba(239, 68, 68, 0.42)'
                    : 'rgba(18, 12, 8, 0.52)',
                  borderColor: pressedState.brake
                    ? 'rgba(248, 113, 113, 0.9)'
                    : 'rgba(255, 224, 184, 0.28)',
                }}
              >
                <ArrowDown className="h-5 w-5 text-rose-200" />
                <span className="mt-0.5 text-[9px] font-bold tracking-wider text-rose-100/85 uppercase">
                  Brake
                </span>
              </button>

              <button
                type="button"
                aria-label="Accelerate"
                data-testid="touch-accelerate"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                  setControlKey('accelerate', true);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  setControlKey('accelerate', false);
                }}
                onPointerLeave={(e) => {
                  e.stopPropagation();
                  setControlKey('accelerate', false);
                }}
                onPointerCancel={(e) => {
                  e.stopPropagation();
                  setControlKey('accelerate', false);
                }}
                className="touch-pedal-btn-tall flex touch-none select-none flex-col items-center justify-center rounded-2xl border backdrop-blur-xs transition-transform active:scale-95"
                style={{
                  backgroundColor: pressedState.accelerate
                    ? 'rgba(16, 185, 129, 0.38)'
                    : 'rgba(18, 12, 8, 0.56)',
                  borderColor: pressedState.accelerate
                    ? 'rgba(52, 211, 153, 0.9)'
                    : 'rgba(255, 224, 184, 0.32)',
                }}
              >
                <ArrowUp className="h-6 w-6 text-emerald-200" />
                <span className="mt-0.5 text-[9px] font-bold tracking-wider text-emerald-100/90 uppercase">
                  Gas
                </span>
              </button>

              {hud.gameMode !== 'mountain-pass' && (
                <button
                  type="button"
                  aria-label="Nitro boost"
                  data-testid="touch-nitrous"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
                    setControlKey('boost', true);
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    setControlKey('boost', false);
                  }}
                  onPointerLeave={(e) => {
                    e.stopPropagation();
                    setControlKey('boost', false);
                  }}
                  onPointerCancel={(e) => {
                    e.stopPropagation();
                    setControlKey('boost', false);
                  }}
                  className="touch-pedal-btn flex touch-none select-none flex-col items-center justify-center rounded-2xl border backdrop-blur-xs transition-transform active:scale-95"
                  style={{
                    backgroundColor: pressedState.boost
                      ? 'rgba(56, 189, 248, 0.48)'
                      : 'rgba(245, 158, 11, 0.36)',
                    borderColor: pressedState.boost
                      ? 'rgba(125, 211, 252, 0.95)'
                      : 'rgba(253, 224, 71, 0.65)',
                  }}
                >
                  <Flame className="h-5 w-5 text-amber-100" />
                  <span className="mt-0.5 text-[9px] font-bold tracking-wider text-amber-50 uppercase">
                    Nitro
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Bottom-Center Telemetry Dock */}
        <div
          className={`flex items-center justify-between rounded-xl border px-2 py-1.5 sm:px-4 sm:py-2 md:px-5 md:py-2.5 ${
            hud.gameMode === 'mountain-pass'
              ? 'w-auto gap-1.5 sm:gap-3'
              : isMobile
                ? 'w-[clamp(176px,32vw,290px)] gap-1.5 sm:gap-2.5'
                : 'w-full max-w-[460px] gap-4 sm:max-w-[372px] md:max-w-[460px]'
          }`}
          style={{
            backgroundColor: 'rgba(18, 12, 8, 0.76)',
            borderColor: 'rgba(255, 224, 184, 0.18)',
          }}
        >
          {/* Armor Integrity (disabled & hidden in Free Roam and Mountain Pass) */}
          {hud.gameMode !== 'free-roam' && hud.gameMode !== 'mountain-pass' && (
            <>
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-1 text-[10px] font-medium text-amber-200/75 sm:text-[11px]">
                  <Shield className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                  <span>Armor</span>
                </div>
                <div className="flex items-center gap-1" aria-label={`Armor ${hud.integrity} of ${hud.maxIntegrity}`}>
                  {Array.from({ length: hud.maxIntegrity }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-2.5 rounded-sm transition-colors duration-200 ${isMobile ? 'w-3.5' : 'w-5'}`}
                      style={{
                        backgroundColor:
                          i < hud.integrity ? '#f59e0b' : 'rgba(255, 255, 255, 0.14)',
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="h-7 w-px bg-amber-100/15 sm:h-8" />
            </>
          )}

          {/* Nitro Gauge (disabled & hidden in Mountain Pass scenic mode) */}
          {hud.gameMode !== 'mountain-pass' && (
            <div className="flex min-w-[72px] flex-1 flex-col gap-1 sm:min-w-[96px]">
              <div className="flex items-center justify-between text-[10px] font-medium text-amber-200/75 sm:text-[11px]">
                <span className="flex items-center gap-1">
                  <Flame className={`h-3 w-3 sm:h-3.5 sm:w-3.5 ${hud.isBoosting ? 'text-sky-300' : ''}`} />
                  <span>Nitro</span>
                  {!isMobile && <span className="hidden text-[10px] text-amber-200/50 sm:inline">(F)</span>}
                </span>
                <span className="tabular-nums">{hud.unlimitedNitro ? '∞' : `${hud.nitro}%`}</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-sm bg-white/12 sm:h-2.5">
                <div
                  className="h-full transition-[width] duration-100"
                  style={{
                    width: `${hud.unlimitedNitro ? 100 : hud.nitro}%`,
                    backgroundColor: hud.isBoosting
                      ? '#38bdf8'
                      : hud.unlimitedNitro
                        ? '#fb923c'
                        : '#f59e0b',
                  }}
                />
              </div>
            </div>
          )}

          {/* Mobile inline speed badge + touch Radio ON/OFF toggle right beside it */}
          {isMobile ? (
            <>
              {hud.gameMode !== 'mountain-pass' && <div className="h-7 w-px bg-amber-100/15" />}
              <div className="flex flex-col items-end leading-none" aria-label={`Speed ${hud.speedKmh} kilometers per hour`}>
                <span className="font-display tabular-nums text-base font-bold text-amber-50">
                  {hud.speedKmh}
                </span>
                <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-amber-200/65">
                  km/h
                </span>
              </div>
              <div className="h-7 w-px bg-amber-100/15" />
              <button
                type="button"
                data-testid="radio-toggle-mobile"
                onClick={(e) => {
                  e.stopPropagation();
                  rcutRadio.toggle();
                }}
                aria-label={radio.enabled ? 'Turn off RCUT radio' : 'Turn on RCUT radio'}
                aria-pressed={radio.enabled}
                className="pointer-events-auto flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center rounded-lg border transition-colors active:scale-95"
                style={{
                  backgroundColor: radio.enabled
                    ? 'rgba(245, 158, 11, 0.28)'
                    : 'rgba(255, 255, 255, 0.06)',
                  borderColor: radio.enabled
                    ? 'rgba(251, 191, 36, 0.8)'
                    : 'rgba(255, 224, 184, 0.22)',
                  color: radio.enabled ? '#fde68a' : 'rgba(254, 243, 199, 0.75)',
                }}
              >
                <Radio className={`h-4 w-4 ${radio.enabled ? 'text-amber-300' : ''}`} />
              </button>
              {hud.gameMode === 'mountain-pass' && onToggleAutoSteer && (
                <>
                  <div className="h-7 w-px bg-amber-100/15" />
                  <button
                    type="button"
                    data-testid="autosteer-toggle-mobile"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleAutoSteer();
                    }}
                    aria-label={hud.autoSteer ? 'Disable Auto-Steer' : 'Enable Auto-Steer'}
                    aria-pressed={Boolean(hud.autoSteer)}
                    className="pointer-events-auto flex h-9 shrink-0 touch-manipulation items-center gap-1 rounded-lg border px-2.5 text-[11px] font-bold tracking-wide transition-colors active:scale-95"
                    style={{
                      backgroundColor: hud.autoSteer
                        ? 'rgba(14, 165, 233, 0.34)'
                        : 'rgba(255, 255, 255, 0.06)',
                      borderColor: hud.autoSteer
                        ? 'rgba(125, 211, 252, 0.88)'
                        : 'rgba(255, 224, 184, 0.22)',
                      color: hud.autoSteer ? '#e0f2fe' : 'rgba(254, 243, 199, 0.82)',
                    }}
                  >
                    <Navigation className={`h-3.5 w-3.5 ${hud.autoSteer ? 'text-sky-200' : ''}`} />
                    <span>Auto</span>
                  </button>
                </>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              {hud.gameMode === 'mountain-pass' && onToggleAutoSteer && (
                <button
                  type="button"
                  data-testid="autosteer-toggle-desktop"
                  onClick={onToggleAutoSteer}
                  title={hud.autoSteer ? 'Turn off Auto-Steer' : 'Turn on Auto-Steer'}
                  aria-label={hud.autoSteer ? 'Disable Auto-Steer' : 'Enable Auto-Steer'}
                  aria-pressed={Boolean(hud.autoSteer)}
                  className="pointer-events-auto hidden h-9 cursor-pointer items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors hover:border-sky-300/75 focus-visible:outline-2 focus-visible:outline-sky-400 whitespace-nowrap shrink-0 sm:flex"
                  style={{
                    backgroundColor: hud.autoSteer
                      ? 'rgba(14, 165, 233, 0.32)'
                      : 'rgba(255, 255, 255, 0.06)',
                    borderColor: hud.autoSteer
                      ? 'rgba(125, 211, 252, 0.85)'
                      : 'rgba(255, 224, 184, 0.2)',
                    color: hud.autoSteer ? '#e0f2fe' : '#fef3c7',
                  }}
                >
                  <Navigation className={`h-3.5 w-3.5 ${hud.autoSteer ? 'text-sky-200' : 'text-amber-200/80'}`} />
                  <span>{hud.autoSteer ? 'Auto-Steer: ON' : 'Auto-Steer'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCycleCamera}
                title="Switch camera (C)"
                className="pointer-events-auto hidden h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold text-amber-50 transition-colors hover:border-amber-300/60 hover:text-amber-200 focus-visible:outline-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0 sm:flex"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  borderColor: 'rgba(255, 224, 184, 0.2)',
                }}
              >
                <Camera className="h-3.5 w-3.5" />
                <span>{CAMERA_LABELS[hud.cameraMode]}</span>
              </button>
            </div>
          )}
        </div>

        {/* Hidden MP3 picker shared by PC & Mobile tuner */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,audio/mpeg"
          multiple
          onChange={handleMp3Change}
          className="hidden"
          aria-hidden="true"
        />

        {/* Desktop Radio ON/OFF toggle button right beside the Speedometer + expandable tuner */}
        {!isMobile && (
          <>
            {radio.enabled && (
              <div className="pointer-events-auto absolute right-0 bottom-[122px] z-20 hidden w-[296px] sm:block">
                <RcutTunerCard
                  radio={radio}
                  onLoadMp3s={handleLoadMp3Click}
                  onClose={() => rcutRadio.turnOff()}
                />
              </div>
            )}

            <button
              type="button"
              data-testid="radio-toggle-desktop"
              onClick={() => rcutRadio.toggle()}
              title={radio.enabled ? 'Turn off RCUT Radio (R)' : 'Turn on RCUT Radio (R)'}
              aria-label={radio.enabled ? 'Turn off RCUT radio' : 'Turn on RCUT radio'}
              aria-pressed={radio.enabled}
              className="pointer-events-auto absolute right-[122px] bottom-2.5 hidden h-11 cursor-pointer items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold shadow-lg transition-all hover:border-amber-300/70 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 sm:flex"
              style={{
                backgroundColor: radio.enabled
                  ? 'rgba(245, 158, 11, 0.26)'
                  : 'rgba(18, 12, 8, 0.84)',
                borderColor: radio.enabled
                  ? 'rgba(251, 191, 36, 0.82)'
                  : 'rgba(255, 224, 184, 0.22)',
                color: radio.enabled ? '#fef3c7' : 'rgba(254, 243, 199, 0.82)',
              }}
            >
              <Radio className={`h-4 w-4 ${radio.enabled ? 'text-amber-300' : 'text-amber-200/70'}`} />
              <span className="font-display tracking-wide">
                {radio.enabled ? 'ON' : 'OFF'}
              </span>
              <span className="text-[10px] text-amber-200/55">(R)</span>
            </button>

            <SpeedometerGauge
              speedKmh={hud.speedKmh}
              isBoosting={hud.isBoosting}
              isHandbraking={hud.isHandbraking}
            />
          </>
        )}

        {/* Mobile/APK expandable mini radio tuner anchored cleanly above the telemetry dock */}
        {isMobile && radio.enabled && (
          <div
            className="pointer-events-auto fixed left-1/2 z-20 w-[min(320px,calc(100vw-24px))] -translate-x-1/2"
            style={{ bottom: 'max(4.75rem, calc(var(--safe-bottom) + 4.25rem))' }}
          >
            <RcutTunerCard
              radio={radio}
              onLoadMp3s={handleLoadMp3Click}
              onClose={() => rcutRadio.turnOff()}
              compact
            />
          </div>
        )}
      </div>
    </div>
    </>
  );
}

export function RcutTunerCard({
  radio,
  onLoadMp3s,
  onClose,
  compact = false,
}: {
  radio: RadioStateSnapshot;
  onLoadMp3s: () => void;
  onClose: () => void;
  compact?: boolean;
}) {
  return (
    <div
      role="region"
      aria-label="RCUT Radio controls"
      onPointerDown={(e) => e.stopPropagation()}
      className={`rounded-xl border shadow-[0_12px_32px_rgba(0,0,0,0.62)] backdrop-blur-sm ${
        compact ? 'p-2.5' : 'p-3'
      }`}
      style={{
        backgroundColor: 'rgba(18, 12, 8, 0.90)',
        borderColor: 'rgba(251, 191, 36, 0.34)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              radio.phase === 'standby'
                ? 'bg-sky-400/75'
                : 'animate-pulse bg-amber-400'
            }`}
            aria-hidden="true"
          />
          <Radio className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate font-display text-xs font-bold tracking-wide text-amber-100">
            RCUT — Radio
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Turn off radio"
          title="Turn off radio"
          className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md border border-amber-200/15 bg-white/5 text-amber-200/75 transition-colors hover:border-amber-300/50 hover:text-amber-50"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Live status line */}
      <div className="mt-1.5 truncate text-[11px] font-medium text-amber-200/90">
        {radio.lastError ? (
          <span className="text-red-300">{radio.lastError}</span>
        ) : radio.muted ? (
          <span className="text-amber-200/60">Muted · {radio.statusLabel}</span>
        ) : (
          radio.statusLabel
        )}
      </div>

      {/* Prev / Next + Volume slider */}
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => rcutRadio.prev()}
          aria-label="Previous track"
          title="Previous"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-amber-200/20 bg-white/6 text-amber-100 transition-colors hover:border-amber-300/60 hover:bg-amber-500/20 active:scale-95"
        >
          <SkipBack className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => rcutRadio.next()}
          aria-label="Next track"
          title="Next"
          className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-amber-200/20 bg-white/6 text-amber-100 transition-colors hover:border-amber-300/60 hover:bg-amber-500/20 active:scale-95"
        >
          <SkipForward className="h-3.5 w-3.5" />
        </button>

        <div className="ml-1 flex flex-1 items-center gap-1.5">
          {radio.volume <= 0.01 || radio.muted ? (
            <VolumeX className="h-3.5 w-3.5 shrink-0 text-amber-200/60" />
          ) : (
            <Volume2 className="h-3.5 w-3.5 shrink-0 text-amber-300/85" />
          )}
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={radio.volume}
            onChange={(e) => rcutRadio.setVolume(Number(e.target.value))}
            aria-label="Radio volume"
            className="canyon-range w-full"
          />
          <span className="w-7 text-right text-[10px] font-semibold tabular-nums text-amber-200/75">
            {Math.round(radio.volume * 100)}
          </span>
        </div>
      </div>

      {/* AI DJ Voice Style selector */}
      <div className="mt-2 grid grid-cols-3 gap-1" role="group" aria-label="AI DJ Voice Style">
        {DJ_STYLE_OPTIONS.map((opt) => {
          const active = radio.djStyle === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => rcutRadio.setDjStyle(opt.id)}
              aria-pressed={active}
              className={`cursor-pointer rounded-md border px-1.5 py-1 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'border-amber-300/80 bg-amber-500/30 text-amber-50'
                  : 'border-amber-200/14 bg-white/5 text-amber-100/70 hover:border-amber-300/40 hover:text-amber-50'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Load My MP3s row */}
      <div className="mt-2 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onLoadMp3s}
          className="flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/18 px-2.5 py-1.5 text-[11px] font-semibold text-amber-100 transition-colors hover:border-amber-300/70 hover:bg-amber-500/30 active:scale-[0.98]"
        >
          <FolderPlus className="h-3.5 w-3.5 text-amber-300" />
          <span>+ Load My MP3s</span>
        </button>

        {radio.tracks.length > 0 && (
          <button
            type="button"
            onClick={() => rcutRadio.clearTracks()}
            aria-label="Clear loaded MP3 tracks"
            title={`Clear ${radio.tracks.length} loaded track${radio.tracks.length === 1 ? '' : 's'}`}
            className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-200/18 bg-white/5 px-2 text-[10px] font-semibold text-amber-200/75 transition-colors hover:border-red-400/55 hover:bg-red-500/20 hover:text-red-200"
          >
            <span className="tabular-nums">{radio.tracks.length}</span>
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {radio.tracks.length === 0 && (
        <div className="mt-1.5 truncate text-[9px] text-amber-200/55" title={radio.scanFolderLabel}>
          Folder: {radio.scanFolderLabel}
        </div>
      )}
    </div>
  );
}

const MAX_SPEED_SCALE = 280;
const ARC_START_DEG = -130;
const ARC_SWEEP_DEG = 260;

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function SpeedometerGauge({
  speedKmh,
  isBoosting,
  isHandbraking,
}: {
  speedKmh: number;
  isBoosting: boolean;
  isHandbraking: boolean;
}) {
  const clamped = Math.max(0, Math.min(MAX_SPEED_SCALE, speedKmh));
  const ratio = clamped / MAX_SPEED_SCALE;
  const needleDeg = ARC_START_DEG + ratio * ARC_SWEEP_DEG;
  const cx = 56;
  const cy = 56;
  const radius = 44;

  const trackPath = describeArc(cx, cy, radius, ARC_START_DEG, ARC_START_DEG + ARC_SWEEP_DEG);
  const redlinePath = describeArc(cx, cy, radius, ARC_START_DEG + ARC_SWEEP_DEG * 0.78, ARC_START_DEG + ARC_SWEEP_DEG);
  const activeEnd = ARC_START_DEG + Math.max(0.5, ratio * ARC_SWEEP_DEG);
  const activePath = ratio > 0.004 ? describeArc(cx, cy, radius, ARC_START_DEG, activeEnd) : null;
  const needleTip = polarToCartesian(cx, cy, 36, needleDeg);
  const accentColor = isHandbraking ? '#ef4444' : isBoosting ? '#38bdf8' : '#f59e0b';

  const majorTicks = [0, 40, 80, 120, 160, 200, 240, 280];

  return (
    <div
      className="pointer-events-none absolute right-0 bottom-0 hidden h-[112px] w-[112px] select-none flex-col items-center justify-center rounded-full border shadow-xl sm:flex"
      style={{
        backgroundColor: 'rgba(18, 12, 8, 0.84)',
        borderColor: isHandbraking
          ? 'rgba(239, 68, 68, 0.55)'
          : isBoosting
            ? 'rgba(56, 189, 248, 0.55)'
            : 'rgba(255, 224, 184, 0.22)',
      }}
      aria-label={`Speed ${speedKmh} kilometers per hour`}
    >
      <svg viewBox="0 0 112 112" className="h-full w-full">
        {/* Base dial track */}
        <path d={trackPath} fill="none" stroke="rgba(255, 232, 205, 0.14)" strokeWidth="6" strokeLinecap="round" />
        {/* Redline band */}
        <path d={redlinePath} fill="none" stroke="rgba(239, 68, 68, 0.55)" strokeWidth="6" strokeLinecap="round" />
        {/* Live speed progress arc */}
        {activePath && (
          <path d={activePath} fill="none" stroke={accentColor} strokeWidth="6" strokeLinecap="round" />
        )}
        {/* Major tick marks */}
        {majorTicks.map((t) => {
          const deg = ARC_START_DEG + (t / MAX_SPEED_SCALE) * ARC_SWEEP_DEG;
          const pOuter = polarToCartesian(cx, cy, 41, deg);
          const pInner = polarToCartesian(cx, cy, 34, deg);
          return (
            <line
              key={t}
              x1={pInner.x}
              y1={pInner.y}
              x2={pOuter.x}
              y2={pOuter.y}
              stroke={t >= 220 ? 'rgba(248, 113, 113, 0.85)' : 'rgba(255, 243, 199, 0.55)'}
              strokeWidth={t % 80 === 0 ? 1.8 : 1.1}
            />
          );
        })}
        {/* Needle */}
        <line
          x1={cx}
          y1={cy}
          x2={needleTip.x}
          y2={needleTip.y}
          stroke={isHandbraking ? '#f87171' : '#fef3c7'}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx={cx} cy={cy} r="4.5" fill={accentColor} />
        <circle cx={cx} cy={cy} r="2" fill="#120c08" />
      </svg>

      {/* Digital accurate speed readout */}
      <div className="absolute inset-x-0 bottom-4 flex flex-col items-center leading-none">
        <span className="font-display tabular-nums text-[22px] font-bold tracking-tight text-amber-50">
          {speedKmh}
        </span>
        <span
          className={`mt-0.5 text-[9px] font-bold tracking-wider uppercase ${
            isHandbraking ? 'text-red-400' : isBoosting ? 'text-sky-300' : 'text-amber-200/70'
          }`}
        >
          {isHandbraking ? 'Brake' : 'km/h'}
        </span>
      </div>
    </div>
  );
}
