import { useState, type ReactNode } from 'react';
import {
  Camera,
  Car,
  ChevronDown,
  Cpu,
  Droplets,
  Film,
  Gauge,
  Palette,
  Smartphone,
  Sparkles,
  SunMedium,
  Trees,
  Zap,
} from 'lucide-react';
import { assessHybridRtGpuCapability, type GpuInfo } from '../game/gpu';
import { buildGraphicsPresetPatch } from '../game/platform';
import {
  CINEMA_PRESET_OPTIONS,
  MOUNTAIN_CINEMA_PRESET_OPTIONS,
  CUSTOM_LIVERY_ID,
  PLAYER_LIVERIES,
  TONE_MAPPING_OPTIONS,
  type BuggyModelTier,
  type CameraMode,
  type CinemaPresetId,
  type GameSettings,
  type MobileQualityOverride,
  type MobileTier,
  type PlatformInfo,
  type ToneMappingMode,
} from '../game/types';
import { isMountainCinemaPreset } from '../game/cinema';
import { CustomPaintPicker } from './CustomPaintPicker';

interface GraphicsSettingsPanelProps {
  settings: GameSettings;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  platform?: PlatformInfo;
  gpuInfo?: GpuInfo | null;
  mobileAutoTier?: MobileTier;
  includeCameraAndVehicle?: boolean;
  compact?: boolean;
  isMountainPass?: boolean;
}

const CAMERA_OPTIONS: { id: CameraMode; label: string }[] = [
  { id: 'chase', label: 'Chase' },
  { id: 'close', label: 'Close' },
  { id: 'hood', label: 'Hood' },
  { id: 'cockpit', label: 'Cockpit' },
];

interface RallyToggleProps {
  label: string;
  ariaLabel?: string;
  description?: string;
  icon: ReactNode;
  checked: boolean;
  onToggle: () => void;
}

export function RallyToggle({
  label,
  ariaLabel,
  description,
  icon,
  checked,
  onToggle,
}: RallyToggleProps) {
  return (
    <div className="rally-option-row flex items-center justify-between gap-2.5 rounded-xl px-2 py-1.5 sm:gap-4 sm:px-2.5 sm:py-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${
            checked ? 'bg-amber-500/20 text-amber-300' : 'bg-white/[0.05] text-amber-100/55'
          }`}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <div className="text-xs font-semibold leading-tight text-amber-50/95">{label}</div>
          {description ? (
            <div className="mt-0.5 text-[11px] leading-snug text-amber-100/55">{description}</div>
          ) : null}
        </div>
      </div>

      <button
        type="button"
        aria-label={ariaLabel ?? label}
        aria-pressed={checked}
        onClick={onToggle}
        className="group flex shrink-0 cursor-pointer items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 active:scale-[0.96]"
      >
        <span
          className={`w-6 text-right font-display text-[11px] font-bold tracking-wide transition-colors ${
            checked ? 'text-amber-300' : 'text-amber-100/45 group-hover:text-amber-100/70'
          }`}
        >
          {checked ? 'On' : 'Off'}
        </span>
        <span
          className="rally-toggle-track relative inline-flex h-6 w-11 items-center rounded-full border p-0.5"
          style={{
            backgroundColor: checked ? 'rgba(245, 158, 11, 0.28)' : 'rgba(255, 255, 255, 0.06)',
            borderColor: checked ? 'rgba(251, 191, 36, 0.72)' : 'rgba(255, 224, 184, 0.2)',
            boxShadow: checked ? '0 0 14px rgba(245, 158, 11, 0.28)' : 'inset 0 1px 3px rgba(0,0,0,0.45)',
          }}
        >
          <span
            className="rally-toggle-thumb block h-4 w-4 rounded-full shadow-sm"
            style={{
              background: checked
                ? 'linear-gradient(180deg, #fef08a 0%, #f59e0b 100%)'
                : 'linear-gradient(180deg, #e7e0d6 0%, #9b9187 100%)',
              transform: checked ? 'translateX(20px)' : 'translateX(0px)',
            }}
          />
        </span>
      </button>
    </div>
  );
}

function CategoryHeading({
  icon,
  title,
}: {
  icon: ReactNode;
  title: string;
}) {
  return (
    <div className="mb-1.5 flex items-center gap-2 px-2.5">
      <span className="text-amber-400">{icon}</span>
      <h3 className="font-display text-xs font-bold tracking-wider text-amber-300/95">
        {title}
      </h3>
      <span className="h-px flex-1 bg-gradient-to-r from-amber-300/25 to-transparent" aria-hidden="true" />
    </div>
  );
}

export function GraphicsSettingsPanel({
  settings,
  onUpdateSettings,
  platform,
  gpuInfo,
  mobileAutoTier = 'high',
  includeCameraAndVehicle = true,
  compact = false,
  isMountainPass = false,
}: GraphicsSettingsPanelProps) {
  const sectionGap = compact ? 'space-y-4' : 'space-y-5';
  const isMobilePlatform = Boolean(platform?.isMobile);
  const hybridRtCapability = assessHybridRtGpuCapability(
    gpuInfo?.rendererName,
    gpuInfo?.isSoftware
  );
  const [customPickerOpen, setCustomPickerOpen] = useState(
    () => settings.liveryId === CUSTOM_LIVERY_ID
  );

  return (
    <div className={sectionGap}>
      {/* Category 1: Camera & Vehicle */}
      {includeCameraAndVehicle && (
        <section aria-label="Camera and vehicle settings">
          <CategoryHeading icon={<Car className="h-3.5 w-3.5" />} title="Camera & Vehicle" />
          <div className="space-y-1">
            <div className="rally-option-row flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-1.5 sm:gap-3 sm:px-2.5 sm:py-2">
              <div className="flex items-center gap-2 sm:gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-amber-300">
                  <Camera className="h-3.5 w-3.5" />
                </span>
                <span className="text-xs font-semibold text-amber-50/95">Camera Angle</span>
              </div>
              <div
                className="flex flex-wrap items-center gap-1 rounded-lg border p-1"
                style={{
                  backgroundColor: 'rgba(10, 6, 4, 0.52)',
                  borderColor: 'rgba(255, 224, 184, 0.14)',
                }}
              >
                {CAMERA_OPTIONS.map((opt) => {
                  const active = settings.cameraMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ cameraMode: opt.id })}
                      className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.95] ${
                        active
                          ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-stone-950 shadow-[0_2px_10px_rgba(245,158,11,0.35)]'
                          : 'text-amber-100/70 hover:bg-white/[0.05] hover:text-amber-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rally-option-row flex flex-wrap items-center justify-between gap-2 rounded-xl px-2 py-1.5 sm:gap-4 sm:px-2.5 sm:py-2">
              <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-amber-300">
                  <Car className="h-3.5 w-3.5" />
                </span>
                <div>
                  <div className="text-xs font-semibold text-amber-50/95">Vehicle Models</div>
                  <div className="mt-0.5 text-[11px] text-amber-100/55">
                    Standard buggy or high-detail coupe
                  </div>
                </div>
              </div>
              <div
                className="flex items-center gap-1 rounded-lg border p-1"
                style={{
                  backgroundColor: 'rgba(10, 6, 4, 0.52)',
                  borderColor: 'rgba(255, 224, 184, 0.14)',
                }}
              >
                {(['low', 'high'] as BuggyModelTier[]).map((tier) => {
                  const active = settings.modelTier === tier;
                  return (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => onUpdateSettings({ modelTier: tier })}
                      className={`cursor-pointer rounded-md px-3 py-1 text-xs font-semibold capitalize whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.95] ${
                        active
                          ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-stone-950 shadow-[0_2px_10px_rgba(245,158,11,0.35)]'
                          : 'text-amber-100/70 hover:bg-white/[0.05] hover:text-amber-50'
                      }`}
                    >
                      {tier}
                    </button>
                  );
                })}
              </div>
            </div>

            {settings.modelTier === 'low' && (
              <div className="rally-option-row rounded-xl px-2 py-1.5 sm:px-2.5 sm:py-2">
                <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
                  <div className="flex items-center gap-2 sm:gap-2.5">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-amber-300">
                      <Palette className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-xs font-semibold text-amber-50/95">Buggy Paint</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    {PLAYER_LIVERIES.map((livery) => {
                      const active = livery.id === settings.liveryId;
                      return (
                        <button
                          key={livery.id}
                          type="button"
                          onClick={() => {
                            setCustomPickerOpen(false);
                            onUpdateSettings({ liveryId: livery.id });
                          }}
                          title={livery.name}
                          aria-label={`Select ${livery.name} paint`}
                          className="h-6 w-6 cursor-pointer rounded-full border-2 transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400"
                          style={{
                            backgroundColor: livery.body,
                            borderColor: active ? '#fef3c7' : 'rgba(255,255,255,0.22)',
                            boxShadow: active ? `0 0 10px ${livery.body}` : undefined,
                            transform: active ? 'scale(1.16)' : 'scale(1)',
                          }}
                        />
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setCustomPickerOpen((prev) =>
                          settings.liveryId === CUSTOM_LIVERY_ID ? !prev : true
                        );
                        onUpdateSettings({ liveryId: CUSTOM_LIVERY_ID });
                      }}
                      title="Custom Paint"
                      aria-label="Select Custom paint"
                      aria-pressed={settings.liveryId === CUSTOM_LIVERY_ID}
                      className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 transition-transform duration-150 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-amber-400"
                      style={{
                        background:
                          settings.liveryId === CUSTOM_LIVERY_ID
                            ? settings.customColor
                            : 'conic-gradient(#ff3b30, #ff9500, #ffcc00, #34c759, #00c7be, #007aff, #af52de, #ff3b30)',
                        borderColor:
                          settings.liveryId === CUSTOM_LIVERY_ID
                            ? '#fef3c7'
                            : 'rgba(255,255,255,0.28)',
                        boxShadow:
                          settings.liveryId === CUSTOM_LIVERY_ID
                            ? `0 0 10px ${settings.customColor}`
                            : undefined,
                        transform:
                          settings.liveryId === CUSTOM_LIVERY_ID ? 'scale(1.16)' : 'scale(1)',
                      }}
                    />
                  </div>
                </div>
                {settings.liveryId === CUSTOM_LIVERY_ID && customPickerOpen && (
                  <div className="mt-2.5 flex justify-end pl-2 sm:pl-9">
                    <CustomPaintPicker
                      compact
                      color={settings.customColor}
                      onChange={(hex) =>
                        onUpdateSettings({ liveryId: CUSTOM_LIVERY_ID, customColor: hex })
                      }
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Category 2: Visual Effects */}
      <section aria-label="Visual effects settings">
        <CategoryHeading icon={<Sparkles className="h-3.5 w-3.5" />} title="Visual Effects" />
        <div className="space-y-1">
          <RallyToggle
            label="Better Reflections"
            description="Planar reflections across canyon water washes"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            checked={!!settings.betterReflections}
            onToggle={() => onUpdateSettings({ betterReflections: !settings.betterReflections })}
          />
          <RallyToggle
            label="Motion Blur"
            description="Lightweight 6-sample high-speed dash blur"
            icon={<Gauge className="h-3.5 w-3.5" />}
            checked={!!settings.motionBlur}
            onToggle={() => onUpdateSettings({ motionBlur: !settings.motionBlur })}
          />
          <RallyToggle
            label="Bloom & Glow"
            description="HDR glow on lava, nitro, lamps, and boost pads"
            icon={<SunMedium className="h-3.5 w-3.5" />}
            checked={settings.bloom !== false}
            onToggle={() => onUpdateSettings({ bloom: settings.bloom === false ? true : false })}
          />
          <RallyToggle
            label="Remove Water Puddles"
            description="Disables wet road reflections for extra FPS"
            icon={<Droplets className="h-3.5 w-3.5" />}
            checked={!!settings.removeWaterPuddles}
            onToggle={() => onUpdateSettings({ removeWaterPuddles: !settings.removeWaterPuddles })}
          />
          <RallyToggle
            label="3D Foliage"
            ariaLabel="3D Foliage"
            description="True 3D alpine trees, grass tufts, shrubs & drooping palm fronds"
            icon={<Trees className="h-3.5 w-3.5" />}
            checked={!!settings.foliage3d}
            onToggle={() => onUpdateSettings({ foliage3d: !settings.foliage3d })}
          />
        </div>
      </section>

      {/* Category 3: Color & Tone Mapping */}
      <section aria-label="Color and tone mapping settings">
        <CategoryHeading icon={<Palette className="h-3.5 w-3.5" />} title="Color & Tone Mapping" />
        <div className="space-y-1.5">
          <RallyToggle
            label="Use Tone Mapping"
            ariaLabel="Use Tone Mapping"
            description="Switch between cinematic HDR tone curves"
            icon={<Palette className="h-3.5 w-3.5" />}
            checked={!!settings.toneMappingEnabled}
            onToggle={() => {
              const nextEnabled = !settings.toneMappingEnabled;
              onUpdateSettings(
                nextEnabled
                  ? { toneMappingEnabled: true, useCinemaPreset: false }
                  : { toneMappingEnabled: false }
              );
            }}
          />
          <div className="px-2 pl-2 pt-0.5 sm:px-2.5 sm:pl-12">
            <div className="relative">
              <select
                aria-label="Tone Mapping Mode"
                disabled={!settings.toneMappingEnabled || !!settings.useCinemaPreset}
                value={settings.toneMappingMode || 'aces'}
                onChange={(e) =>
                  onUpdateSettings({ toneMappingMode: e.target.value as ToneMappingMode })
                }
                className={`w-full appearance-none rounded-lg border py-2 pl-3 pr-9 text-xs font-semibold outline-none transition-all ${
                  settings.toneMappingEnabled && !settings.useCinemaPreset
                    ? 'cursor-pointer text-amber-50 hover:border-amber-300/70 focus:border-amber-400'
                    : 'cursor-not-allowed text-amber-100/40 opacity-50'
                }`}
                style={{
                  backgroundColor: 'rgba(10, 6, 4, 0.65)',
                  borderColor:
                    settings.toneMappingEnabled && !settings.useCinemaPreset
                      ? 'rgba(245, 158, 11, 0.45)'
                      : 'rgba(255, 224, 184, 0.14)',
                }}
              >
                {TONE_MAPPING_OPTIONS.map((option) => (
                  <option
                    key={option.value}
                    value={option.value}
                    className="bg-[#1a120c] text-amber-50"
                  >
                    {option.label}
                  </option>
                ))}
              </select>
              <ChevronDown
                className={`pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 ${
                  settings.toneMappingEnabled && !settings.useCinemaPreset
                    ? 'text-amber-300'
                    : 'text-amber-100/35'
                }`}
              />
            </div>
          </div>

          <RallyToggle
            label="Use Cinema Preset"
            ariaLabel="Use Cinema Preset"
            description="24.00 FPS cadence, AgX film grading & shutter blur (local only)"
            icon={<Film className="h-3.5 w-3.5" />}
            checked={!!settings.useCinemaPreset}
            onToggle={() => {
              const nextEnabled = !settings.useCinemaPreset;
              onUpdateSettings(
                nextEnabled
                  ? { useCinemaPreset: true, toneMappingEnabled: false }
                  : { useCinemaPreset: false }
              );
            }}
          />
          {settings.useCinemaPreset ? (
            <div className="rally-modal-enter px-2 pl-2 pt-0.5 sm:px-2.5 sm:pl-12">
              <div className="relative">
                <select
                  aria-label="Cinema Preset"
                  value={settings.cinemaPreset || 'mad-max'}
                  onChange={(e) =>
                    onUpdateSettings({ cinemaPreset: e.target.value as CinemaPresetId })
                  }
                  className="w-full cursor-pointer appearance-none rounded-lg border py-2 pl-3 pr-9 text-xs font-semibold text-amber-50 outline-none transition-colors hover:border-amber-300/70 focus:border-amber-400"
                  style={{
                    backgroundColor: 'rgba(10, 6, 4, 0.65)',
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                  }}
                >
                  {(isMountainPass || isMountainCinemaPreset(settings.cinemaPreset)
                    ? MOUNTAIN_CINEMA_PRESET_OPTIONS
                    : CINEMA_PRESET_OPTIONS
                  ).map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                      className="bg-[#1a120c] text-amber-50"
                    >
                      {option.label} ({option.shutter})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-300" />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      {/* Category 4: Performance & Hardware */}
      <section aria-label="Performance and hardware settings">
        <CategoryHeading icon={<Zap className="h-3.5 w-3.5" />} title="Performance & Hardware" />
        <div className="space-y-1">
          <div className="rally-option-row flex flex-wrap items-center justify-between gap-3 rounded-xl px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  settings.mobile60fps
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold leading-tight text-amber-50/95">
                  Graphics Quality Preset
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-amber-100/55">
                  {settings.mobile60fps
                    ? '0.85x–1.0x DRS · Lambert shading · No MSAA · Contact shadows · 120m cull'
                    : isMobilePlatform
                      ? 'High-end mobile rendering with full effects'
                      : 'Desktop Ultra/High quality with CSM shadows & planar reflections'}
                </div>
              </div>
            </div>
            <div
              className="flex items-center gap-1 rounded-lg border p-1"
              role="group"
              aria-label="Graphics quality presets"
              style={{
                backgroundColor: 'rgba(10, 6, 4, 0.52)',
                borderColor: 'rgba(255, 224, 184, 0.14)',
              }}
            >
              <button
                type="button"
                aria-pressed={!settings.mobile60fps}
                onClick={() => onUpdateSettings(buildGraphicsPresetPatch('desktop'))}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.95] ${
                  !settings.mobile60fps
                    ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-stone-950 shadow-[0_2px_10px_rgba(245,158,11,0.35)]'
                    : 'text-amber-100/70 hover:bg-white/[0.05] hover:text-amber-50'
                }`}
              >
                {isMobilePlatform ? 'High' : 'Desktop'}
              </button>
              <button
                type="button"
                data-testid="preset-60fps-mobile"
                aria-pressed={!!settings.mobile60fps}
                onClick={() => onUpdateSettings(buildGraphicsPresetPatch('mobile-60fps'))}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.95] ${
                  settings.mobile60fps
                    ? 'bg-gradient-to-b from-emerald-300 to-emerald-500 text-stone-950 shadow-[0_2px_10px_rgba(16,185,129,0.35)]'
                    : 'text-amber-100/70 hover:bg-white/[0.05] hover:text-amber-50'
                }`}
              >
                60 FPS Mobile
              </button>
            </div>
          </div>

          {!isMobilePlatform ? (
            <>
              <RallyToggle
                label="Use Dedicated GPU (High Performance)"
                ariaLabel="Use Dedicated GPU (High Performance)"
                description="Off uses integrated graphics; On requests discrete GPU"
                icon={<Cpu className="h-3.5 w-3.5" />}
                checked={!!settings.useDedicatedGpu}
                onToggle={() => onUpdateSettings({ useDedicatedGpu: !settings.useDedicatedGpu })}
              />
              <div className="space-y-1.5">
                <RallyToggle
                  label="Hybrid RT-Style Graphics"
                  ariaLabel="Hybrid RT-Style Graphics"
                  description="SSGI, sharper planar & screen-space reflections, volumetric lighting & god rays · Recommended for NVIDIA RTX 3050 and above"
                  icon={<SunMedium className="h-3.5 w-3.5" />}
                  checked={!!settings.hybridRtPipeline}
                  onToggle={() =>
                    onUpdateSettings({ hybridRtPipeline: !settings.hybridRtPipeline })
                  }
                />
                <div className="px-2 pl-2 sm:px-2.5 sm:pl-12">
                  <div
                    data-testid="hybrid-rt-gpu-status"
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug ${
                      hybridRtCapability.capable
                        ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200/95'
                        : 'border-amber-400/30 bg-amber-500/10 text-amber-200/85'
                    }`}
                  >
                    {hybridRtCapability.statusLabel}
                    {gpuInfo?.rendererName && !hybridRtCapability.capable
                      ? ` · Detected: ${gpuInfo.rendererName}`
                      : ''}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="rally-option-row space-y-1.5 rounded-xl px-2.5 py-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                  <Smartphone className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold leading-tight text-amber-50/95">
                    Mobile Performance Tier
                  </div>
                  <div className="mt-0.5 text-[11px] leading-snug text-amber-100/55">
                    Auto-detected:{' '}
                    {mobileAutoTier === 'low' ? 'Low-End 720p' : 'High-End 1080p'}
                  </div>
                </div>
              </div>
              <div className="pl-2 pt-0.5 sm:pl-9.5">
                <div className="relative">
                  <select
                    aria-label="Mobile Performance Tier"
                    value={settings.mobileQualityOverride || 'auto'}
                    onChange={(e) => {
                      const val = e.target.value as MobileQualityOverride;
                      if (val === 'mobile-60fps') {
                        onUpdateSettings(buildGraphicsPresetPatch('mobile-60fps'));
                      } else {
                        onUpdateSettings({
                          mobile60fps: false,
                          mobileQualityOverride: val,
                        });
                      }
                    }}
                    className="w-full cursor-pointer appearance-none rounded-lg border py-2 pl-3 pr-9 text-xs font-semibold text-amber-50 outline-none transition-colors hover:border-amber-300/70 focus:border-amber-400"
                    style={{
                      backgroundColor: 'rgba(10, 6, 4, 0.65)',
                      borderColor: 'rgba(245, 158, 11, 0.45)',
                    }}
                  >
                    <option value="mobile-60fps" className="bg-[#1a120c] text-amber-50">
                      60 FPS Mobile (Recommended)
                    </option>
                    <option value="auto" className="bg-[#1a120c] text-amber-50">
                      Auto ({mobileAutoTier === 'low' ? 'Low-End 720p' : 'High-End 1080p'})
                    </option>
                    <option value="low" className="bg-[#1a120c] text-amber-50">
                      Low-End 720p
                    </option>
                    <option value="high" className="bg-[#1a120c] text-amber-50">
                      High-End 1080p
                    </option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-300" />
                </div>
              </div>
            </div>
          )}
          <RallyToggle
            label="Show FPS"
            ariaLabel="Show FPS"
            description={
              isMobilePlatform
                ? 'True FPS, frame time, 1% low, draw calls, mobile tier & GPU'
                : 'True uncapped FPS, frame time, 1% low, draw calls & GPU'
            }
            icon={<Gauge className="h-3.5 w-3.5" />}
            checked={!!settings.showFps}
            onToggle={() => onUpdateSettings({ showFps: !settings.showFps })}
          />
        </div>
      </section>
    </div>
  );
}
