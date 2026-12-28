import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Flame,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Mountain,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldOff,
  Sun,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wind,
  Zap,
} from 'lucide-react';
import { rcutRadio } from '../game/audio';
import type { GpuInfo } from '../game/gpu';
import { buildGraphicsPresetPatch } from '../game/platform';
import { cleanRoomCode, type MultiplayerRoomMode } from '../game/multiplayer';
import type { RadioStateSnapshot } from '../game/radioBridge';
import {
  CUSTOM_LIVERY_ID,
  PLAYER_LIVERIES,
  type BuggyModelTier,
  type GameMode,
  type GameSettings,
  type MobileTier,
  type PlatformInfo,
  type VehicleType,
} from '../game/types';
import { VEHICLE_CATALOG } from '../game/vehicles';
import { CustomPaintPicker } from './CustomPaintPicker';
import { GraphicsSettingsPanel } from './GraphicsSettingsPanel';
import { RcutTunerCard } from './HudOverlay';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleOverlayProps {
  bestDistance: number;
  bestScore: number;
  liveryId: string;
  customColor: string;
  modelTier: BuggyModelTier;
  vehicleType: VehicleType;
  muted: boolean;
  settings?: GameSettings;
  platform?: PlatformInfo;
  gpuInfo?: GpuInfo | null;
  mobileAutoTier?: MobileTier;
  onStartMode: (mode: GameMode) => void;
  onSelectLivery: (id: string) => void;
  onSelectCustomColor: (hex: string) => void;
  onSelectModelTier: (tier: BuggyModelTier) => void;
  onSelectVehicle: (vehicleType: VehicleType, modelTier: BuggyModelTier) => void;
  onSetShowroomMode?: (active: boolean) => void;
  onSetShowroomAutoSpin?: (active: boolean) => void;
  onResetShowroomCamera?: () => void;
  onToggleMute: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onUpdateSettings?: (partial: Partial<GameSettings>) => void;
  onCreateRoom: (username: string, mode: MultiplayerRoomMode) => void;
  onJoinRoom: (username: string, code: string) => void;
  multiplayerStatus: string | null;
  multiplayerError: string | null;
  isConnecting: boolean;
}

export function TitleOverlay({
  bestDistance,
  bestScore,
  liveryId,
  customColor,
  modelTier,
  vehicleType,
  muted,
  settings,
  platform,
  gpuInfo,
  mobileAutoTier,
  onStartMode,
  onSelectLivery,
  onSelectCustomColor,
  onSelectModelTier,
  onSelectVehicle,
  onSetShowroomMode,
  onSetShowroomAutoSpin,
  onResetShowroomCamera,
  onToggleMute,
  isFullscreen = false,
  onToggleFullscreen,
  onUpdateSettings,
  onCreateRoom,
  onJoinRoom,
  multiplayerStatus,
  multiplayerError,
  isConnecting,
}: TitleOverlayProps) {
  const [showModeSelect, setShowModeSelect] = useState(false);
  const [showMultiplayer, setShowMultiplayer] = useState(false);
  const [showRideShowroom, setShowRideShowroom] = useState(false);
  const [showroomAutoSpin, setShowroomAutoSpin] = useState(true);
  const [showCustomPicker, setShowCustomPicker] = useState(false);
  const customPickerWrapRef = useRef<HTMLDivElement | null>(null);
  const showroomPickerWrapRef = useRef<HTMLDivElement | null>(null);
  const radioFileInputRef = useRef<HTMLInputElement | null>(null);
  const [radio, setRadio] = useState<RadioStateSnapshot>(() => rcutRadio.getSnapshot());

  useEffect(() => {
    rcutRadio.initPlatformScan();
    return rcutRadio.subscribe(setRadio);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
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
      if (showMultiplayer) return;
      e.preventDefault();
      rcutRadio.toggle();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMultiplayer]);

  const activeVehicleIdx = Math.max(
    0,
    VEHICLE_CATALOG.findIndex((v) => v.vehicleType === vehicleType)
  );
  const activeVehicle = VEHICLE_CATALOG[activeVehicleIdx] ?? VEHICLE_CATALOG[0];

  const cycleVehicle = (dir: -1 | 1) => {
    const nextIdx = (activeVehicleIdx + dir + VEHICLE_CATALOG.length) % VEHICLE_CATALOG.length;
    const next = VEHICLE_CATALOG[nextIdx];
    onSelectVehicle(next.vehicleType, next.modelTier);
  };

  useEffect(() => {
    onSetShowroomMode?.(showRideShowroom);
    if (showRideShowroom) {
      setShowroomAutoSpin(true);
      onSetShowroomAutoSpin?.(true);
    }
    return () => {
      if (showRideShowroom) onSetShowroomMode?.(false);
    };
  }, [showRideShowroom, onSetShowroomMode, onSetShowroomAutoSpin]);

  useEffect(() => {
    if (!showRideShowroom) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        cycleVehicle(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        cycleVehicle(1);
      } else if (e.key === 'Escape') {
        if (showCustomPicker) {
          setShowCustomPicker(false);
        } else {
          setShowRideShowroom(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    if (!showCustomPicker) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      const inMain = customPickerWrapRef.current?.contains(target);
      const inShowroom = showroomPickerWrapRef.current?.contains(target);
      if (!inMain && !inShowroom) {
        setShowCustomPicker(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    return () => window.removeEventListener('pointerdown', handleOutside);
  }, [showCustomPicker]);
  const [showGraphicsOptions, setShowGraphicsOptions] = useState(false);
  const [username, setUsername] = useState(() => {
    try {
      return localStorage.getItem('redline_canyon_username') || 'Player1';
    } catch {
      return 'Player1';
    }
  });
  const [multiplayerRoomMode, setMultiplayerRoomMode] = useState<MultiplayerRoomMode>('endless');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [localInputError, setLocalInputError] = useState<string | null>(null);

  useEffect(() => {
    if (!showModeSelect && !showMultiplayer && !showGraphicsOptions) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowModeSelect(false);
        setShowMultiplayer(false);
        setShowGraphicsOptions(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showModeSelect, showMultiplayer, showGraphicsOptions]);

  return (
    <div className="safe-overlay-pad pointer-events-none fixed inset-0 z-20 flex flex-col justify-between">
      {/* Subtle scrim gradients at top & bottom keeping the center 3D canyon buggy fully clear */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[min(11rem,42dvh)]"
        style={{
          background: 'linear-gradient(to bottom, rgba(20, 12, 6, 0.62), rgba(20, 12, 6, 0))',
        }}
      />
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 h-[min(14rem,48dvh)]"
        style={{
          background: 'linear-gradient(to top, rgba(18, 10, 5, 0.8), rgba(18, 10, 5, 0))',
        }}
      />

      {/* Top row: Custom Redline Canyon wordmark + Day/Night toggle + Radio + Fullscreen + Mute */}
      <div className="relative flex items-start justify-between gap-2 sm:gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-4">
            <div className="inline-block min-w-0">
              <h1 className="title-logo title-logo-fluid whitespace-nowrap">
                <span className="title-word-redline">Redline</span>{' '}
                <span className="title-word-canyon">Canyon</span>
              </h1>
              <div className="title-speedline mt-1 w-full sm:mt-1.5" aria-hidden="true" />
            </div>
            {settings && onUpdateSettings && (
              <div
                role="group"
                aria-label="Time of day"
                className="pointer-events-auto inline-flex shrink-0 items-center gap-0.5 rounded-xl border p-0.5 shadow-[0_8px_24px_rgba(0,0,0,0.4)] transition-colors duration-200 sm:p-1"
                style={{
                  backgroundColor: 'rgba(18, 12, 8, 0.78)',
                  borderColor:
                    settings.timeOfDay === 'night'
                      ? 'rgba(148, 197, 255, 0.34)'
                      : 'rgba(255, 224, 184, 0.28)',
                }}
              >
                <button
                  type="button"
                  aria-label="Day mode"
                  title="Day"
                  aria-pressed={settings.timeOfDay !== 'night'}
                  onClick={() => onUpdateSettings({ timeOfDay: 'day' })}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-all duration-150 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-9 sm:w-9 [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8"
                  style={{
                    backgroundColor:
                      settings.timeOfDay !== 'night' ? 'rgba(245, 158, 11, 0.3)' : 'transparent',
                    color: settings.timeOfDay !== 'night' ? '#fde68a' : 'rgba(254, 243, 199, 0.5)',
                    boxShadow:
                      settings.timeOfDay !== 'night' ? '0 0 12px rgba(245, 158, 11, 0.28)' : undefined,
                  }}
                >
                  <Sun className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Night mode"
                  title="Night"
                  aria-pressed={settings.timeOfDay === 'night'}
                  onClick={() => onUpdateSettings({ timeOfDay: 'night' })}
                  className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg transition-all duration-150 hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-sky-400 sm:h-9 sm:w-9 [@media(max-height:520px)]:h-8 [@media(max-height:520px)]:w-8"
                  style={{
                    backgroundColor:
                      settings.timeOfDay === 'night' ? 'rgba(96, 165, 250, 0.3)' : 'transparent',
                    color: settings.timeOfDay === 'night' ? '#bae6fd' : 'rgba(254, 243, 199, 0.5)',
                    boxShadow:
                      settings.timeOfDay === 'night' ? '0 0 12px rgba(96, 165, 250, 0.3)' : undefined,
                  }}
                >
                  <Moon className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
          <div className="title-subtext-fluid mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-medium tracking-wide text-amber-100/85 sm:mt-2.5 [@media(max-height:520px)]:mt-1">
            <span>Endless Dune Buggy Racing</span>
            {(bestDistance > 0 || bestScore > 0) && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Best {bestDistance.toLocaleString()} m</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{bestScore.toLocaleString()} pts</span>
              </>
            )}
          </div>
        </div>

        <div className="pointer-events-auto relative flex shrink-0 items-center gap-1.5 sm:gap-2">
          <PWAInstallButton />

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? 'Exit full screen' : 'Enter full screen'}
              aria-pressed={isFullscreen}
              title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              className="rally-btn-secondary flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:w-11 [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:w-9"
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4 sm:h-5 sm:w-5" />
              ) : (
                <Maximize2 className="h-4 w-4 sm:h-5 sm:w-5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => rcutRadio.toggle()}
            aria-label={radio.enabled ? 'Turn off RCUT radio' : 'Turn on RCUT radio'}
            aria-pressed={radio.enabled}
            title={radio.enabled ? 'RCUT Radio ON (R)' : 'RCUT Radio OFF (R)'}
            className="rally-btn-secondary flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:w-11 [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:w-9"
            style={
              radio.enabled
                ? {
                    backgroundColor: 'rgba(245, 158, 11, 0.28)',
                    borderColor: 'rgba(251, 191, 36, 0.8)',
                    color: '#fde68a',
                  }
                : undefined
            }
          >
            <Radio className="h-4 w-4 sm:h-5 sm:w-5" />
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="rally-btn-secondary flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:w-11 [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:w-9"
          >
            {muted ? (
              <VolumeX className="h-4 w-4 sm:h-5 sm:w-5" />
            ) : (
              <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" />
            )}
          </button>

          <input
            ref={radioFileInputRef}
            type="file"
            accept=".mp3,audio/mpeg"
            multiple
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                rcutRadio.loadPickerFiles(e.target.files);
              }
              e.target.value = '';
            }}
            className="hidden"
            aria-hidden="true"
          />

          {radio.enabled && (
            <div className="absolute top-11 right-0 z-30 w-[min(288px,calc(100vw-2rem))] sm:top-13">
              <RcutTunerCard
                radio={radio}
                onLoadMp3s={() => radioFileInputRef.current?.click()}
                onClose={() => rcutRadio.turnOff()}
              />
            </div>
          )}
        </div>
      </div>

      {/* Mode Selection overlay shown after clicking Start Race */}
      {showModeSelect ? (
        <div className="rally-backdrop-enter safe-modal-pad pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-xs">
          <div
            className="rally-modal-enter canyon-scroll max-h-full w-full max-w-md overflow-y-auto rounded-2xl border p-4 shadow-[0_28px_80px_rgba(0,0,0,0.72)] sm:p-6 [@media(max-height:520px)]:max-w-2xl [@media(max-height:520px)]:p-4"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.94)',
              borderColor: 'rgba(255, 224, 184, 0.24)',
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="select-mode-heading"
          >
            <div className="flex items-center justify-between gap-3 border-b border-amber-200/12 pb-3 sm:pb-4">
              <h2
                id="select-mode-heading"
                className="font-display text-[clamp(1.25rem,3.6vw,1.875rem)] font-bold tracking-tight text-amber-50"
              >
                Select Mode
              </h2>
              <button
                type="button"
                onClick={() => setShowModeSelect(false)}
                className="rally-btn-secondary flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-amber-400 sm:px-3.5 sm:py-2"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            </div>

            <div className="mt-3 flex flex-col gap-2.5 sm:mt-5 sm:gap-3 [@media(max-height:520px)]:grid [@media(max-height:520px)]:grid-cols-2">
              <button
                type="button"
                onClick={() => onStartMode('normal')}
                className="rally-mode-card group flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left hover:border-amber-400/80 hover:bg-amber-500/12 focus-visible:outline-2 focus-visible:outline-amber-400 sm:gap-4 sm:p-4"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 224, 184, 0.18)',
                }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-400 transition-all duration-150 group-hover:scale-105 group-hover:bg-amber-500 group-hover:text-stone-950 sm:h-11 sm:w-11">
                  <ShieldAlert className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-sm font-bold text-amber-50 sm:text-lg">Normal</span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-amber-100/70 sm:text-xs">
                    Collisions register and reduce your health points
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStartMode('no-collision')}
                className="rally-mode-card group flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left hover:border-sky-400/80 hover:bg-sky-500/12 focus-visible:outline-2 focus-visible:outline-sky-400 sm:gap-4 sm:p-4"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 224, 184, 0.18)',
                }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-500/20 text-sky-300 transition-all duration-150 group-hover:scale-105 group-hover:bg-sky-400 group-hover:text-stone-950 sm:h-11 sm:w-11">
                  <ShieldOff className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-sm font-bold text-amber-50 sm:text-lg">
                    No Collision
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-amber-100/70 sm:text-xs">
                    No crash damage — pass through hazards safely
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStartMode('rush-hour')}
                className="rally-mode-card group flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left hover:border-orange-400/80 hover:bg-orange-500/12 focus-visible:outline-2 focus-visible:outline-orange-400 sm:gap-4 sm:p-4"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 224, 184, 0.18)',
                }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/20 text-orange-300 transition-all duration-150 group-hover:scale-105 group-hover:bg-orange-400 group-hover:text-stone-950 sm:h-11 sm:w-11">
                  <Flame className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-sm font-bold text-amber-50 sm:text-lg">
                    Rush Hour
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-amber-100/70 sm:text-xs">
                    Unlimited nitrous (hold F nonstop) · No Collision on · no nitro tank pickups
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onStartMode('weather-hazard')}
                className="rally-mode-card group flex w-full cursor-pointer items-center gap-3 rounded-xl border p-3 text-left hover:border-yellow-400/80 hover:bg-yellow-500/12 focus-visible:outline-2 focus-visible:outline-yellow-400 sm:gap-4 sm:p-4"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 224, 184, 0.18)',
                }}
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-yellow-500/20 text-yellow-300 transition-all duration-150 group-hover:scale-105 group-hover:bg-yellow-400 group-hover:text-stone-950 sm:h-11 sm:w-11">
                  <Wind className="h-4 w-4 sm:h-5 sm:w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-display text-sm font-bold text-amber-50 sm:text-lg">
                    Weather Hazard
                  </span>
                  <span className="mt-0.5 block text-[11px] leading-snug text-amber-100/70 sm:text-xs">
                    Sandstorm &amp; No Collision on · normal nitrous pickups
                  </span>
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Multiplayer modal */}
      {showMultiplayer ? (
        <div className="safe-modal-pad pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/60 backdrop-blur-xs">
          <div
            className="canyon-scroll max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border p-4 shadow-[0_24px_70px_rgba(0,0,0,0.7)] sm:p-6 [@media(max-height:520px)]:p-4"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.94)',
              borderColor: 'rgba(255, 224, 184, 0.24)',
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="multiplayer-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2
                  id="multiplayer-heading"
                  className="flex items-center gap-2 font-display text-[clamp(1.25rem,3.6vw,1.875rem)] font-bold tracking-tight text-amber-50"
                >
                  <Users className="h-5 w-5 shrink-0 text-amber-400 sm:h-6 sm:w-6" />
                  <span>Multiplayer</span>
                </h2>
                <p className="mt-0.5 text-[11px] text-amber-100/70 sm:mt-1 sm:text-xs">
                  Peer-to-peer online rooms · Drive and explore together
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMultiplayer(false);
                  setLocalInputError(null);
                }}
                className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-amber-100/80 transition-colors hover:border-amber-300/60 hover:text-amber-50 focus-visible:outline-2 focus-visible:outline-amber-400"
                style={{
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  borderColor: 'rgba(255, 224, 184, 0.18)',
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Single Player</span>
              </button>
            </div>

            {/* Username Input */}
            <div
              className="mt-5 rounded-xl border p-4"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                borderColor: 'rgba(255, 224, 184, 0.16)',
              }}
            >
              <label
                htmlFor="multiplayer-username"
                className="block text-xs font-bold uppercase tracking-wider text-amber-200/90"
              >
                Driver Username
              </label>
              <div className="mt-2 flex items-center gap-3">
                <input
                  id="multiplayer-username"
                  type="text"
                  maxLength={14}
                  placeholder="Player1"
                  value={username}
                  onChange={(e) => {
                    const val = e.target.value;
                    setUsername(val);
                    try {
                      localStorage.setItem('redline_canyon_username', val);
                    } catch {}
                    setLocalInputError(null);
                  }}
                  className="w-full rounded-lg border px-3.5 py-2.5 font-display text-base font-semibold text-amber-50 placeholder:text-stone-500 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  style={{
                    backgroundColor: 'rgba(10, 6, 4, 0.75)',
                    borderColor: 'rgba(255, 224, 184, 0.22)',
                  }}
                />
              </div>
              <span className="mt-1.5 block text-[11px] text-amber-100/60">
                Shown on your vehicle's floating nametag above your buggy
              </span>
            </div>

            {/* Mutually Exclusive Mode Selector for Multiplayer Room */}
            <div
              className="mt-4 rounded-xl border p-4"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                borderColor: 'rgba(255, 224, 184, 0.16)',
              }}
            >
              <label className="block text-xs font-bold uppercase tracking-wider text-amber-200/90 mb-2">
                Room Game Mode
              </label>
              <div
                className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                role="radiogroup"
                aria-label="Multiplayer room mode selector"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={multiplayerRoomMode === 'endless'}
                  onClick={() => setMultiplayerRoomMode('endless')}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 font-display text-xs sm:text-sm font-bold tracking-wide transition-all ${
                    multiplayerRoomMode === 'endless'
                      ? 'border-amber-400 bg-amber-500/25 text-amber-200 shadow-[0_0_14px_rgba(245,158,11,0.25)]'
                      : 'border-amber-200/15 bg-black/40 text-amber-100/60 hover:border-amber-200/35 hover:text-amber-100'
                  }`}
                >
                  <Trophy className="h-4 w-4 shrink-0" />
                  <span>Endless Race</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={multiplayerRoomMode === 'free-roam'}
                  onClick={() => setMultiplayerRoomMode('free-roam')}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 font-display text-xs sm:text-sm font-bold tracking-wide transition-all ${
                    multiplayerRoomMode === 'free-roam'
                      ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200 shadow-[0_0_14px_rgba(16,185,129,0.25)]'
                      : 'border-amber-200/15 bg-black/40 text-amber-100/60 hover:border-amber-200/35 hover:text-amber-100'
                  }`}
                >
                  <Compass className="h-4 w-4 shrink-0" />
                  <span>Free Roam</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={multiplayerRoomMode === 'mountain-pass'}
                  onClick={() => setMultiplayerRoomMode('mountain-pass')}
                  className={`flex items-center justify-center gap-2 rounded-xl border p-2.5 font-display text-xs sm:text-sm font-bold tracking-wide transition-all ${
                    multiplayerRoomMode === 'mountain-pass'
                      ? 'border-sky-400 bg-sky-500/25 text-sky-200 shadow-[0_0_14px_rgba(56,189,248,0.25)]'
                      : 'border-amber-200/15 bg-black/40 text-amber-100/60 hover:border-amber-200/35 hover:text-amber-100'
                  }`}
                >
                  <Mountain className="h-4 w-4 shrink-0" />
                  <span>Mountain Pass</span>
                </button>
              </div>
              <span className="mt-2 block text-[11px] text-amber-100/60">
                {multiplayerRoomMode === 'endless'
                  ? 'High-speed highway racing with oncoming traffic and nitro pickups'
                  : multiplayerRoomMode === 'free-roam'
                    ? 'Open-world 3,000m desert sandbox with dunes, volcano, and oasis waterfall'
                    : 'Endless scenic lakefront mountain highway cruise with zero AI traffic'}
              </span>
            </div>

            {/* Action 1: Create Room */}
            <div
              className="mt-4 rounded-xl border p-4"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                borderColor: 'rgba(255, 224, 184, 0.16)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-amber-100 sm:text-base">Host a New Room</h3>
                  <p className="mt-0.5 text-[11px] text-amber-100/70 sm:text-xs">
                    Generates a 5-letter code you can share with friends
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isConnecting}
                  onClick={() => {
                    const trimmed = username.trim();
                    if (!trimmed) {
                      setLocalInputError('Please enter a username before hosting.');
                      return;
                    }
                    setLocalInputError(null);
                    onCreateRoom(trimmed, multiplayerRoomMode);
                  }}
                  className="flex h-10 shrink-0 items-center gap-2 rounded-xl bg-amber-500 px-4 font-display text-xs font-bold text-stone-950 shadow-[0_4px_16px_rgba(245,158,11,0.25)] transition-all hover:bg-amber-400 active:scale-[0.98] disabled:opacity-50 sm:h-11 sm:px-5 sm:text-sm"
                >
                  {isConnecting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4 fill-stone-950" />
                  )}
                  <span>Create Room</span>
                </button>
              </div>
            </div>

            {/* Action 2: Join Room */}
            <div
              className="mt-4 rounded-xl border p-4"
              style={{
                backgroundColor: 'rgba(255, 255, 255, 0.03)',
                borderColor: 'rgba(255, 224, 184, 0.16)',
              }}
            >
              <h3 className="font-display text-base font-bold text-amber-100">Join Existing Room</h3>
              <p className="mt-0.5 text-xs text-amber-100/70">
                Enter your friend's 5-letter code to spawn directly beside them
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2.5 sm:gap-3">
                <input
                  type="text"
                  maxLength={5}
                  placeholder="CODE"
                  value={roomCodeInput}
                  onChange={(e) => {
                    setRoomCodeInput(cleanRoomCode(e.target.value));
                    setLocalInputError(null);
                  }}
                  className="w-32 rounded-lg border px-3 py-2 text-center font-mono text-lg font-bold uppercase tracking-widest text-amber-300 placeholder:text-stone-600 focus:border-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-400 sm:w-36 sm:text-xl"
                  style={{
                    backgroundColor: 'rgba(10, 6, 4, 0.75)',
                    borderColor: 'rgba(255, 224, 184, 0.22)',
                  }}
                />

                <button
                  type="button"
                  disabled={isConnecting || roomCodeInput.length !== 5}
                  onClick={() => {
                    const trimmed = username.trim();
                    if (!trimmed) {
                      setLocalInputError('Please enter a username before joining.');
                      return;
                    }
                    const clean = cleanRoomCode(roomCodeInput);
                    if (clean.length !== 5) {
                      setLocalInputError('Room code must be 5 characters.');
                      return;
                    }
                    setLocalInputError(null);
                    onJoinRoom(trimmed, clean);
                  }}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-500/20 px-5 font-display text-sm font-bold text-sky-200 transition-all hover:bg-sky-500/30 active:scale-[0.98] disabled:opacity-40"
                >
                  {isConnecting ? (
                    <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
                  ) : (
                    <Users className="h-4 w-4 text-sky-300" />
                  )}
                  <span>Join Room</span>
                </button>
              </div>
            </div>

            {/* Status / Error feedback */}
            {multiplayerStatus && (
              <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-amber-400/40 bg-amber-500/15 p-3 text-xs font-medium text-amber-200">
                <Loader2 className="h-4 w-4 animate-spin text-amber-400 shrink-0" />
                <span>{multiplayerStatus}</span>
              </div>
            )}

            {(multiplayerError || localInputError) && (
              <div className="mt-4 rounded-xl border border-red-500/40 bg-red-950/70 p-3 text-xs font-semibold text-red-200">
                {multiplayerError || localInputError}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Categorized Graphics Options Modal */}
      {showGraphicsOptions && settings && onUpdateSettings ? (
        <div className="rally-backdrop-enter safe-modal-pad pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-black/62 backdrop-blur-xs">
          <div
            className="rally-modal-enter canyon-scroll max-h-full w-full max-w-xl overflow-y-auto rounded-2xl border p-4 shadow-[0_28px_80px_rgba(0,0,0,0.75)] sm:p-6 [@media(max-height:520px)]:p-4"
            style={{
              backgroundColor: 'rgba(18, 12, 8, 0.95)',
              borderColor: 'rgba(255, 224, 184, 0.24)',
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="graphics-heading"
          >
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/12 pb-3 sm:mb-5 sm:pb-4">
              <div className="min-w-0">
                <h2
                  id="graphics-heading"
                  className="flex items-center gap-2 font-display text-[clamp(1.2rem,3.6vw,1.875rem)] font-bold tracking-tight text-amber-50"
                >
                  <Monitor className="h-5 w-5 shrink-0 text-amber-400 sm:h-6 sm:w-6" />
                  <span>Graphics Options</span>
                </h2>
                <p className="mt-0.5 text-[11px] text-amber-100/60 sm:mt-1 sm:text-xs">
                  Camera · Visual Effects · Tone Mapping · Performance
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGraphicsOptions(false)}
                className="rally-btn-secondary flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>
            </div>

            <div
              className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3"
              role="group"
              aria-label="Quick graphics quality presets"
              style={{
                backgroundColor: settings.mobile60fps
                  ? 'rgba(16, 185, 129, 0.12)'
                  : 'rgba(255, 255, 255, 0.04)',
                borderColor: settings.mobile60fps
                  ? 'rgba(52, 211, 153, 0.48)'
                  : 'rgba(255, 224, 184, 0.18)',
              }}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    settings.mobile60fps
                      ? 'bg-emerald-500/25 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  <Zap className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-amber-50">
                    {settings.mobile60fps ? '60 FPS Mobile Active' : 'Desktop Ultra / High'}
                  </div>
                  <div className="text-[11px] text-amber-100/65">
                    {settings.mobile60fps
                      ? '0.85x–1.0x DRS · Lambert shading · No MSAA · Contact shadows · 120m cull'
                      : 'One-tap preset for smooth 60 FPS on Android & mid-range GPUs'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                data-testid="title-preset-60fps-mobile"
                aria-pressed={!!settings.mobile60fps}
                onClick={() =>
                  onUpdateSettings(
                    buildGraphicsPresetPatch(settings.mobile60fps ? 'desktop' : 'mobile-60fps')
                  )
                }
                className={`cursor-pointer rounded-lg px-3.5 py-2 font-display text-xs font-bold whitespace-nowrap transition-all active:scale-[0.96] focus-visible:outline-2 ${
                  settings.mobile60fps
                    ? 'bg-emerald-400 text-stone-950 shadow-[0_2px_12px_rgba(52,211,153,0.35)] focus-visible:outline-emerald-300'
                    : 'border border-emerald-400/50 bg-emerald-500/18 text-emerald-200 hover:bg-emerald-500/28 focus-visible:outline-emerald-400'
                }`}
              >
                {settings.mobile60fps ? 'Switch to Full Quality' : '60 FPS Mobile'}
              </button>
            </div>

            <GraphicsSettingsPanel
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              platform={platform}
              gpuInfo={gpuInfo}
              mobileAutoTier={mobileAutoTier}
              includeCameraAndVehicle
            />
          </div>
        </div>
      ) : null}

      {/* Live 3D Desert Showcase Vehicle Showroom Overlay (transparent so drag/swipe rotates the live 3D camera 360°) */}
      {showRideShowroom ? (
        <div
          className="safe-overlay-pad pointer-events-none fixed inset-0 z-30 flex flex-col justify-between"
          role="dialog"
          aria-modal="false"
          aria-labelledby="ride-showroom-heading"
        >
          {/* Left & Right side arrow buttons pinned symmetrically clear of notches */}
          <div className="safe-showroom-arrows pointer-events-none fixed inset-x-0 top-1/2 z-40 flex -translate-y-1/2 items-center justify-between">
            <button
              type="button"
              onClick={() => cycleVehicle(-1)}
              aria-label="Previous vehicle"
              title="Previous vehicle (Left Arrow)"
              className="rally-btn-secondary pointer-events-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-amber-200/35 bg-[#120c08]/78 shadow-[0_12px_32px_rgba(0,0,0,0.55)] hover:border-amber-300/80 hover:bg-[#1e140d]/92 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:w-10"
            >
              <ChevronLeft className="h-6 w-6 text-amber-200 sm:h-8 sm:w-8" />
            </button>

            <button
              type="button"
              onClick={() => cycleVehicle(1)}
              aria-label="Next vehicle"
              title="Next vehicle (Right Arrow)"
              className="rally-btn-secondary pointer-events-auto flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-amber-200/35 bg-[#120c08]/78 shadow-[0_12px_32px_rgba(0,0,0,0.55)] hover:border-amber-300/80 hover:bg-[#1e140d]/92 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-14 sm:w-14 [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:w-10"
            >
              <ChevronRight className="h-6 w-6 text-amber-200 sm:h-8 sm:w-8" />
            </button>
          </div>

          {/* Top vehicle badge & Back button */}
          <div className="relative flex items-start justify-between gap-3">
            <div className="pointer-events-none min-w-0 rounded-2xl border border-amber-200/18 bg-[#120c08]/72 px-3 py-2 backdrop-blur-xs sm:px-4 sm:py-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-medium tracking-wide text-amber-200/80 sm:text-xs">
                <span>Ride / Vehicles</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Car #{activeVehicle.number} of {VEHICLE_CATALOG.length}</span>
                <span aria-hidden="true">·</span>
                <span>{activeVehicle.category}</span>
              </div>
              <h2
                id="ride-showroom-heading"
                className="mt-0.5 font-display text-[clamp(1.1rem,3.6vw,2.25rem)] font-bold leading-tight tracking-tight text-amber-50 sm:mt-1"
              >
                <span className="mr-1.5 text-amber-400 tabular-nums sm:mr-2">0{activeVehicle.number}</span>
                {activeVehicle.name}
              </h2>
              <p className="mt-0.5 hidden max-w-md text-[11px] text-amber-100/75 sm:block sm:text-xs [@media(max-height:520px)]:hidden">
                {activeVehicle.description}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowCustomPicker(false);
                setShowRideShowroom(false);
              }}
              className="rally-btn-secondary pointer-events-auto flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-xs font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:gap-2 sm:px-4 sm:text-sm"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-amber-300 sm:h-4 sm:w-4" />
              <span>Back</span>
            </button>
          </div>

          {/* Bottom sleek showroom dock (keeps center 3D desert showcase unobstructed) */}
          <div className="relative flex flex-col items-center gap-1.5 sm:gap-2">
            <div className="pointer-events-none text-[10px] font-medium tracking-wide text-amber-100/75 drop-shadow-[0_1px_6px_rgba(0,0,0,0.85)] sm:text-xs [@media(max-height:430px)]:hidden">
              Drag or swipe to rotate 360° · Use arrows to switch rides
            </div>

            <div
              className="pointer-events-auto flex w-full max-w-4xl flex-col gap-2 rounded-2xl border p-2.5 shadow-[0_20px_60px_rgba(0,0,0,0.62)] backdrop-blur-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-3 [@media(max-height:520px)]:flex-row [@media(max-height:520px)]:items-center [@media(max-height:520px)]:p-2"
              style={{
                backgroundColor: 'rgba(18, 12, 8, 0.86)',
                borderColor: 'rgba(255, 224, 184, 0.24)',
              }}
            >
              {/* Vehicle Cards */}
              <div className="flex items-center gap-2 overflow-x-auto sm:shrink-0">
                {VEHICLE_CATALOG.map((car) => {
                  const selected = car.vehicleType === activeVehicle.vehicleType;
                  return (
                    <button
                      key={car.id}
                      type="button"
                      onClick={() => onSelectVehicle(car.vehicleType, car.modelTier)}
                      aria-pressed={selected}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
                      style={{
                        backgroundColor: selected
                          ? 'rgba(245, 158, 11, 0.2)'
                          : 'rgba(255, 255, 255, 0.05)',
                        borderColor: selected
                          ? 'rgba(251, 191, 36, 0.72)'
                          : 'rgba(255, 224, 184, 0.16)',
                      }}
                    >
                      <span className="font-display text-base font-bold text-amber-400 tabular-nums">
                        0{car.number}
                      </span>
                      <span className="flex flex-col leading-tight">
                        <span className="font-display text-sm font-bold text-amber-50">
                          {car.name}
                        </span>
                        <span className="text-[11px] text-amber-100/65">
                          {selected ? 'Active' : 'Switch'}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Paint Swatches */}
              <div
                ref={showroomPickerWrapRef}
                className="relative flex items-center gap-2 border-t border-amber-200/12 pt-2.5 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4"
              >
                {PLAYER_LIVERIES.map((livery) => {
                  const active = livery.id === liveryId;
                  return (
                    <button
                      key={livery.id}
                      type="button"
                      onClick={() => {
                        setShowCustomPicker(false);
                        onSelectLivery(livery.id);
                      }}
                      title={livery.name}
                      aria-label={`Select ${livery.name} paint`}
                      aria-pressed={active}
                      className="h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400"
                      style={{
                        backgroundColor: livery.body,
                        borderColor: active ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                        transform: active ? 'scale(1.12)' : 'scale(1)',
                      }}
                    />
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    onSelectLivery(CUSTOM_LIVERY_ID);
                    setShowCustomPicker((prev) =>
                      liveryId === CUSTOM_LIVERY_ID ? !prev : true
                    );
                  }}
                  title="Custom Paint"
                  aria-label="Select Custom paint"
                  aria-pressed={liveryId === CUSTOM_LIVERY_ID}
                  className="h-7 w-7 shrink-0 cursor-pointer rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400"
                  style={{
                    background:
                      liveryId === CUSTOM_LIVERY_ID
                        ? customColor
                        : 'conic-gradient(#ff3b30, #ff9500, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)',
                    borderColor:
                      liveryId === CUSTOM_LIVERY_ID ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                    transform: liveryId === CUSTOM_LIVERY_ID ? 'scale(1.12)' : 'scale(1)',
                  }}
                />
                {showCustomPicker && (
                  <div className="absolute bottom-11 left-0 z-50 sm:left-auto sm:right-0">
                    <CustomPaintPicker
                      color={customColor}
                      onChange={onSelectCustomColor}
                    />
                  </div>
                )}
              </div>

              {/* Camera Controls & Confirm */}
              <div className="flex items-center justify-end gap-2 border-t border-amber-200/12 pt-2.5 sm:shrink-0 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4">
                <button
                  type="button"
                  onClick={() => {
                    const next = !showroomAutoSpin;
                    setShowroomAutoSpin(next);
                    onSetShowroomAutoSpin?.(next);
                  }}
                  aria-pressed={showroomAutoSpin}
                  aria-label={showroomAutoSpin ? 'Pause orbit' : 'Resume orbit'}
                  className="rally-btn-secondary flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-xs font-semibold whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  {showroomAutoSpin ? (
                    <Pause className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-amber-300" />
                  )}
                  <span>{showroomAutoSpin ? 'Pause' : 'Spin'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onResetShowroomCamera?.()}
                  aria-label="Reset camera view"
                  title="Reset view"
                  className="rally-btn-secondary flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-amber-400"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCustomPicker(false);
                    setShowRideShowroom(false);
                  }}
                  className="rally-btn-primary flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-4 font-display text-xs font-bold tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-200"
                >
                  <Check className="h-4 w-4" />
                  <span>Select Ride</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* Bottom row: Buggy paint selector + Ride/Vehicles, Graphics, Multiplayer, Start Race */}
      {!showModeSelect && !showMultiplayer && !showGraphicsOptions && !showRideShowroom && (
        <div className="relative flex flex-col items-start justify-between gap-2.5 sm:flex-row sm:items-end sm:gap-4">
          <div className="pointer-events-auto flex min-w-0 flex-col gap-1.5 sm:gap-2.5">
            {/* Models tier selector (Low procedural buggy vs High custom coupe) */}
            <div className="flex items-center gap-2 sm:gap-3">
              <span className="flex items-center gap-1 text-[11px] font-semibold tracking-wide text-amber-100/85 sm:gap-1.5 sm:text-xs">
                <Car className="h-3.5 w-3.5 text-amber-300" />
                <span>Models</span>
              </span>
              <div
                className="flex items-center gap-1 rounded-lg border p-0.5 sm:p-1"
                style={{
                  backgroundColor: 'rgba(18, 12, 8, 0.72)',
                  borderColor: 'rgba(255, 224, 184, 0.2)',
                }}
                role="group"
                aria-label="Player vehicle model"
              >
                {(['low', 'high'] as const).map((tier) => {
                  const active = modelTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => onSelectModelTier(tier)}
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-semibold capitalize transition-colors sm:px-3 sm:py-1 sm:text-xs ${
                        active
                          ? 'bg-amber-500 text-stone-950'
                          : 'text-amber-100/75 hover:text-amber-50'
                      }`}
                    >
                      {tier}
                    </button>
                  );
                })}
              </div>
            </div>

            {modelTier === 'low' ? (
              <div ref={customPickerWrapRef} className="relative flex flex-wrap items-center gap-1.5 sm:gap-2.5">
                {PLAYER_LIVERIES.map((livery) => {
                  const active = livery.id === liveryId;
                  return (
                    <button
                      key={livery.id}
                      type="button"
                      onClick={() => {
                        setShowCustomPicker(false);
                        onSelectLivery(livery.id);
                      }}
                      title={livery.name}
                      aria-label={`Select ${livery.name} paint`}
                      className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-8 sm:w-8 [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6"
                      style={{
                        backgroundColor: livery.body,
                        borderColor: active ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                        transform: active ? 'scale(1.14)' : 'scale(1)',
                      }}
                    />
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    onSelectLivery(CUSTOM_LIVERY_ID);
                    setShowCustomPicker((prev) =>
                      liveryId === CUSTOM_LIVERY_ID ? !prev : true
                    );
                  }}
                  title="Custom Paint"
                  aria-label="Select Custom paint"
                  aria-pressed={liveryId === CUSTOM_LIVERY_ID}
                  className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-8 sm:w-8 [@media(max-height:520px)]:h-6 [@media(max-height:520px)]:w-6"
                  style={{
                    background:
                      liveryId === CUSTOM_LIVERY_ID
                        ? customColor
                        : 'conic-gradient(#ff3b30, #ff9500, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)',
                    borderColor:
                      liveryId === CUSTOM_LIVERY_ID ? '#fef3c7' : 'rgba(255,255,255,0.28)',
                    boxShadow:
                      liveryId === CUSTOM_LIVERY_ID ? `0 0 12px ${customColor}` : undefined,
                    transform: liveryId === CUSTOM_LIVERY_ID ? 'scale(1.14)' : 'scale(1)',
                  }}
                />
                <span className="ml-0.5 text-[11px] font-medium text-amber-100/80 sm:ml-1 sm:text-xs">
                  {liveryId === CUSTOM_LIVERY_ID
                    ? `Custom (${customColor.toUpperCase()})`
                    : PLAYER_LIVERIES.find((l) => l.id === liveryId)?.name}
                </span>
                {showCustomPicker && (
                  <div className="absolute bottom-9 left-0 z-40 sm:bottom-11">
                    <CustomPaintPicker
                      color={customColor}
                      onChange={onSelectCustomColor}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="text-[11px] font-medium text-amber-200/85 sm:text-xs">
                Rusted 6-Series Coupe · Custom High Model
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] text-amber-100/75 sm:gap-x-3 sm:text-xs [@media(max-height:420px)]:hidden">
              {platform?.isMobile ? (
                <>
                  <span>On-screen touch pedals to drive</span>
                  <span aria-hidden="true">·</span>
                  <span>Tap Radio, Auto or Camera on HUD</span>
                </>
              ) : (
                <>
                  <span>A / D or Arrows to steer</span>
                  <span aria-hidden="true">·</span>
                  <span>F for nitro · Space handbrake</span>
                  <span aria-hidden="true">·</span>
                  <span>R for radio</span>
                  <span aria-hidden="true">·</span>
                  <span>Esc / P to pause</span>
                </>
              )}
            </div>
          </div>

          <div className="pointer-events-auto flex w-full flex-wrap items-end justify-start gap-1.5 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-2.5 [@media(max-height:520px)]:w-auto [@media(max-height:520px)]:flex-nowrap">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={() => setShowRideShowroom(true)}
                className="rally-btn-secondary group flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 font-display text-xs font-bold tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-12 sm:gap-2 sm:px-4 sm:text-sm lg:h-14 lg:px-5 lg:text-base [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:text-xs"
              >
                <Car className="h-3.5 w-3.5 text-amber-400 transition-transform duration-150 group-hover:scale-110 sm:h-4 sm:w-4 lg:h-5 lg:w-5" />
                <span>Ride/Vehicles</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGraphicsOptions(true)}
                className="rally-btn-secondary group flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 font-display text-xs font-bold tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-12 sm:gap-2 sm:px-4 sm:text-sm lg:h-14 lg:px-5 lg:text-base [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:text-xs"
              >
                <Monitor className="h-3.5 w-3.5 text-amber-400 transition-transform duration-150 group-hover:scale-110 sm:h-4 sm:w-4 lg:h-5 lg:w-5" />
                <span>Graphics</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowMultiplayer(true);
                  setLocalInputError(null);
                }}
                className="rally-btn-secondary group flex h-10 cursor-pointer items-center gap-1.5 rounded-xl px-2.5 font-display text-xs font-bold tracking-wide whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-12 sm:gap-2 sm:px-4 sm:text-sm lg:h-14 lg:px-6 lg:text-base [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:text-xs"
              >
                <Users className="h-3.5 w-3.5 text-amber-400 transition-transform duration-150 group-hover:scale-110 sm:h-4 sm:w-4 lg:h-5 lg:w-5" />
                <span>Multiplayer</span>
              </button>
            </div>

            {/* Play on top, Free Roam + Mountain Pass underneath */}
            <div className="flex shrink-0 flex-col gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setShowModeSelect(true)}
                className="rally-btn-primary group flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 font-display text-sm font-bold tracking-wide whitespace-nowrap shadow-[0_4px_18px_rgba(245,158,11,0.32)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 sm:h-12 sm:gap-2.5 sm:px-7 sm:text-base lg:h-13 lg:px-8 lg:text-lg [@media(max-height:520px)]:h-10 [@media(max-height:520px)]:px-4 [@media(max-height:520px)]:text-sm"
              >
                <Play className="h-4 w-4 fill-stone-950 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:scale-110 sm:h-5 sm:w-5" />
                <span>Play</span>
              </button>

              <div className="flex items-stretch gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => onStartMode('free-roam')}
                  className="rally-btn-secondary group flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-950/40 px-2.5 font-display text-[11px] font-bold tracking-wide text-emerald-200 whitespace-nowrap shadow-[0_4px_16px_rgba(16,185,129,0.2)] transition-all duration-150 hover:border-emerald-300/70 hover:bg-emerald-900/50 hover:text-emerald-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-emerald-300 sm:h-11 sm:gap-2 sm:px-4 sm:text-sm lg:h-12 lg:px-5 lg:text-base [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:text-[11px]"
                >
                  <Compass className="h-3.5 w-3.5 text-emerald-400 transition-transform duration-150 group-hover:rotate-45 group-hover:scale-110 sm:h-4 sm:w-4 lg:h-5 lg:w-5" />
                  <span>Free Roam</span>
                </button>

                <button
                  type="button"
                  onClick={() => onStartMode('mountain-pass')}
                  className="rally-btn-secondary group flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-950/40 px-2.5 font-display text-[11px] font-bold tracking-wide text-sky-200 whitespace-nowrap shadow-[0_4px_16px_rgba(56,189,248,0.2)] transition-all duration-150 hover:border-sky-300/70 hover:bg-sky-900/50 hover:text-sky-50 active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-sky-300 sm:h-11 sm:gap-2 sm:px-4 sm:text-sm lg:h-12 lg:px-5 lg:text-base [@media(max-height:520px)]:h-9 [@media(max-height:520px)]:px-2.5 [@media(max-height:520px)]:text-[11px]"
                >
                  <Mountain className="h-3.5 w-3.5 text-sky-400 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:scale-110 sm:h-4 sm:w-4 lg:h-5 lg:w-5" />
                  <span>Mountain Pass</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
