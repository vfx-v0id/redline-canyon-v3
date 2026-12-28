import {
  Flame,
  Gauge,
  Home,
  Navigation,
  Play,
  RotateCcw,
  ShieldOff,
  Sliders,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type { GpuInfo } from '../game/gpu';
import type { GameMode, GameSettings, MobileTier, PlatformInfo } from '../game/types';
import { GraphicsSettingsPanel, RallyToggle } from './GraphicsSettingsPanel';

interface PauseModalProps {
  distance: number;
  score: number;
  overtakes: number;
  settings: GameSettings;
  platform?: PlatformInfo;
  gpuInfo?: GpuInfo | null;
  mobileAutoTier?: MobileTier;
  gameMode?: GameMode;
  onResume: () => void;
  onRestart: () => void;
  onQuitToTitle: () => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
}

export function PauseModal({
  distance,
  score,
  overtakes,
  settings,
  platform,
  gpuInfo,
  mobileAutoTier,
  gameMode,
  onResume,
  onRestart,
  onQuitToTitle,
  onUpdateSettings,
}: PauseModalProps) {
  const isMountainPass = gameMode === 'mountain-pass';
  return (
    <div
      className="rally-backdrop-enter safe-modal-pad fixed inset-0 z-30 flex items-center justify-center backdrop-blur-xs"
      style={{ backgroundColor: 'rgba(12, 8, 5, 0.68)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div
        className="rally-modal-enter canyon-scroll max-h-full w-full max-w-lg overflow-y-auto rounded-2xl border p-4 shadow-[0_28px_80px_rgba(0,0,0,0.75)] sm:p-6 [@media(max-height:520px)]:p-4"
        style={{
          backgroundColor: 'rgba(20, 14, 9, 0.95)',
          borderColor: 'rgba(255, 224, 184, 0.24)',
        }}
      >
        {/* Header & Current Run Snapshot */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-amber-100/12 pb-3 sm:gap-4 sm:pb-4">
          <h2 id="pause-title" className="font-display text-[clamp(1.35rem,4vw,1.875rem)] font-bold tracking-tight text-amber-50">
            Paused
          </h2>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-amber-100/75 tabular-nums sm:text-xs">
            <span>{distance.toLocaleString()} m</span>
            <span aria-hidden="true">·</span>
            <span>{score.toLocaleString()} pts</span>
            <span aria-hidden="true">·</span>
            <span>{overtakes} passed</span>
          </div>
        </div>

        {/* Primary Action Buttons */}
        <div className="mt-4 flex flex-col gap-2 sm:mt-5 sm:gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="rally-btn-primary group flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-xl font-display text-sm font-bold tracking-wide focus-visible:outline-2 focus-visible:outline-amber-200 sm:h-12 sm:gap-2.5 sm:text-base"
          >
            <Play className="h-4 w-4 fill-stone-950 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:scale-110" />
            <span>Resume Race</span>
          </button>

          <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={onRestart}
              className="rally-btn-secondary group flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:gap-2 sm:text-sm"
            >
              <RotateCcw className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-rotate-45 sm:h-4 sm:w-4" />
              <span>Restart</span>
            </button>
            <button
              type="button"
              onClick={onQuitToTitle}
              className="rally-btn-secondary group flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-xl text-xs font-semibold focus-visible:outline-2 focus-visible:outline-amber-400 sm:h-11 sm:gap-2 sm:text-sm"
            >
              <Home className="h-3.5 w-3.5 transition-transform duration-150 group-hover:scale-110 sm:h-4 sm:w-4" />
              <span>Title Screen</span>
            </button>
          </div>
        </div>

        {/* Categorized Settings */}
        <div className="mt-6 space-y-5 border-t border-amber-100/12 pt-5">
          {/* Gameplay & Controls */}
          <section aria-label="Gameplay and audio settings">
            <div className="mb-1.5 flex items-center gap-2 px-2.5">
              <span className="text-amber-400">
                <Sliders className="h-3.5 w-3.5" />
              </span>
              <h3 className="font-display text-xs font-bold tracking-wider text-amber-300/95">
                Gameplay &amp; Audio
              </h3>
              <span className="h-px flex-1 bg-gradient-to-r from-amber-300/25 to-transparent" aria-hidden="true" />
            </div>

            <div className="space-y-1">
              <RallyToggle
                label="Sound"
                icon={settings.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                checked={!settings.muted}
                onToggle={() => onUpdateSettings({ muted: !settings.muted })}
              />
              <RallyToggle
                label="No Collision"
                icon={<ShieldOff className="h-3.5 w-3.5" />}
                checked={!!settings.noCollision}
                onToggle={() => onUpdateSettings({ noCollision: !settings.noCollision })}
              />
              <RallyToggle
                label="Unlimited Nitro"
                icon={<Flame className="h-3.5 w-3.5" />}
                checked={!!settings.unlimitedNitro}
                onToggle={() => onUpdateSettings({ unlimitedNitro: !settings.unlimitedNitro })}
              />
              <RallyToggle
                label={isMountainPass ? 'Alpine Blizzard / Snowstorm' : 'Sandstorm'}
                icon={<Wind className="h-3.5 w-3.5" />}
                checked={!!settings.sandstorm}
                onToggle={() => onUpdateSettings({ sandstorm: !settings.sandstorm })}
              />
              {isMountainPass && (
                <>
                  <RallyToggle
                    label="65 KM/H Speed Cap"
                    icon={<Gauge className="h-3.5 w-3.5" />}
                    checked={!!settings.speedCap65}
                    onToggle={() => onUpdateSettings({ speedCap65: !settings.speedCap65 })}
                  />
                  <RallyToggle
                    label="Auto-Steer"
                    icon={<Navigation className="h-3.5 w-3.5" />}
                    checked={!!settings.autoSteer}
                    onToggle={() => onUpdateSettings({ autoSteer: !settings.autoSteer })}
                  />
                </>
              )}

              <div className="rally-option-row space-y-1.5 rounded-xl px-2.5 py-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-50/95">
                  <span>Steering Sensitivity</span>
                  <span className="tabular-nums text-amber-300">{settings.sensitivity.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.1}
                  value={settings.sensitivity}
                  onChange={(e) => onUpdateSettings({ sensitivity: Number(e.target.value) })}
                  className="canyon-range w-full"
                />
              </div>
            </div>
          </section>

          {/* Categorized Graphics Settings (shared with Title Graphics tab) */}
          <div className="border-t border-amber-100/12 pt-5">
            <GraphicsSettingsPanel
              settings={settings}
              onUpdateSettings={onUpdateSettings}
              platform={platform}
              gpuInfo={gpuInfo}
              mobileAutoTier={mobileAutoTier}
              includeCameraAndVehicle
              compact
              isMountainPass={isMountainPass}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
