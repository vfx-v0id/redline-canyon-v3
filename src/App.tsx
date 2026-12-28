import { useCallback, useEffect, useRef, useState } from 'react';
import { GameOverModal } from './components/GameOverModal';
import { HudOverlay } from './components/HudOverlay';
import { PauseModal } from './components/PauseModal';
import { SplashIntro } from './components/SplashIntro';
import { TitleOverlay } from './components/TitleOverlay';
import { applyMutualExclusivity } from './game/cinema';
import { DEFAULT_CUSTOM_PAINT_HEX, normalizeHexColor } from './game/color';
import { CanyonGameEngine } from './game/engine';
import { formatPrimaryFpsLabel } from './game/fpsMetrics';
import type { GpuInfo } from './game/gpu';
import { MultiplayerManager, type MultiplayerInfo } from './game/multiplayer';
import {
  buildGraphicsPresetPatch,
  classifyMobileTier,
  detectBrowserPlatform,
  isFullscreenActive,
  probeMobileGpuRendererSync,
  readMobileHardwareSpecs,
  resolveRenderProfile,
  toggleFullscreen,
  tryEnterFullscreenAndLandscape,
  type DesktopEffectsSnapshot,
} from './game/platform';
import {
  CUSTOM_LIVERY_ID,
  PLAYER_LIVERIES,
  type GameMode,
  type GameSettings,
  type HudSnapshot,
  type MobileTier,
  type PlatformInfo,
  type RenderProfile,
  type RunSummary,
} from './game/types';
import { freeRoamGroundHeight } from './game/freeRoamWorld';
import { mountainPassGroundHeight } from './game/mountainPassWorld';
import { groundHeightAt } from './game/world';

const STORAGE_SETTINGS = 'redline_canyon_settings_v1';
const STORAGE_CUSTOM_COLOR = 'redline_canyon_custom_paint_v1';
const STORAGE_DESKTOP_BACKUP = 'redline_canyon_desktop_effects_backup_v1';

function loadSavedDesktopBackup(): DesktopEffectsSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_DESKTOP_BACKUP);
    if (!raw) return null;
    const obj = JSON.parse(raw) as Partial<DesktopEffectsSnapshot>;
    return {
      betterReflections: Boolean(obj.betterReflections),
      foliage3d: Boolean(obj.foliage3d),
      hybridRtPipeline: Boolean(obj.hybridRtPipeline),
    };
  } catch {
    return null;
  }
}

function loadSavedCustomColor(): string {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_COLOR);
    if (raw) return normalizeHexColor(raw);
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CUSTOM_PAINT_HEX;
}

const DEFAULT_SETTINGS: GameSettings = {
  cameraMode: 'chase',
  muted: false,
  sensitivity: 1.0,
  liveryId: PLAYER_LIVERIES[Math.floor(Math.random() * PLAYER_LIVERIES.length)].id,
  customColor: DEFAULT_CUSTOM_PAINT_HEX,
  modelTier: 'low',
  vehicleType: 'buggy',
  noCollision: false,
  unlimitedNitro: false,
  sandstorm: false,
  speedCap65: false,
  autoSteer: false,
  betterReflections: false,
  removeWaterPuddles: false,
  foliage3d: false,
  motionBlur: false,
  bloom: true,
  toneMappingEnabled: false,
  toneMappingMode: 'aces',
  useCinemaPreset: false,
  cinemaPreset: 'mad-max',
  timeOfDay: 'day',
  useDedicatedGpu: false,
  hybridRtPipeline: false,
  mobile60fps: false,
  mobileQualityOverride: 'auto',
  showFps: false,
};

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  distance: 0,
  bestDistance: 0,
  score: 0,
  bestScore: 0,
  speedKmh: 0,
  maxSpeedKmh: 0,
  nitro: 75,
  unlimitedNitro: false,
  isBoosting: false,
  isHandbraking: false,
  integrity: 3,
  maxIntegrity: 3,
  combo: 1,
  comboTimer: 0,
  overtakes: 0,
  airTime: 0,
  isAirborne: false,
  callout: null,
  elapsedTime: 0,
  cameraMode: 'chase',
  muted: false,
  webglError: null,
  gameMode: 'normal',
  autoSteer: false,
  playerWorldX: 0,
  playerWorldZ: 0,
  playerYaw: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<CanyonGameEngine | null>(null);
  const multiplayerRef = useRef<MultiplayerManager | null>(null);
  const currentUsernameRef = useRef<string>('Player1');
  const fpsSpanRef = useRef<HTMLSpanElement | null>(null);
  const fpsWorkMsRef = useRef<HTMLSpanElement | null>(null);
  const fpsLowRef = useRef<HTMLSpanElement | null>(null);
  const fpsDrawsRef = useRef<HTMLSpanElement | null>(null);

  const [settings, setSettings] = useState<GameSettings>(() => {
    const savedCustom = loadSavedCustomColor();
    const bootPlatform = detectBrowserPlatform();
    const gpuProbe = bootPlatform.isMobile ? probeMobileGpuRendererSync() : { isSoftwareGpu: false };
    const bootAutoTier: MobileTier = bootPlatform.isMobile
      ? classifyMobileTier(readMobileHardwareSpecs(gpuProbe.rendererName, gpuProbe.isSoftwareGpu))
      : 'high';
    const mobileDefaults =
      bootPlatform.isMobile && bootAutoTier === 'low'
        ? buildGraphicsPresetPatch('mobile-60fps')
        : {};
    try {
      const raw = localStorage.getItem(STORAGE_SETTINGS);
      if (raw) {
        const rawObj = JSON.parse(raw) as Partial<GameSettings>;
        const parsed: GameSettings = {
          ...DEFAULT_SETTINGS,
          ...mobileDefaults,
          customColor: savedCustom,
          ...rawObj,
        };
        if (
          typeof rawObj.mobile60fps !== 'boolean' &&
          bootPlatform.isMobile &&
          bootAutoTier === 'low'
        ) {
          Object.assign(parsed, buildGraphicsPresetPatch('mobile-60fps'));
        }
        parsed.customColor = normalizeHexColor(parsed.customColor, savedCustom);
        if (
          parsed.vehicleType !== 'buggy' &&
          parsed.vehicleType !== 'trophy-truck' &&
          parsed.vehicleType !== 'expedition-van' &&
          parsed.vehicleType !== 'desert-bike'
        ) {
          parsed.vehicleType = 'buggy';
        }
        if (parsed.useCinemaPreset && parsed.toneMappingEnabled) {
          parsed.toneMappingEnabled = false;
        }
        return parsed;
      }
    } catch {
      // ignore invalid saved settings
    }
    return { ...DEFAULT_SETTINGS, ...mobileDefaults, customColor: savedCustom };
  });

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [showSplash, setShowSplash] = useState(true);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [titleFade, setTitleFade] = useState(0);
  const [startFade, setStartFade] = useState(0);
  const [fadeActive, setFadeActive] = useState(false);
  const [multiplayerInfo, setMultiplayerInfo] = useState<MultiplayerInfo | null>(null);
  const [multiplayerStatus, setMultiplayerStatus] = useState<string | null>(null);
  const [multiplayerError, setMultiplayerError] = useState<string | null>(null);
  const [isConnecting, setIsConnecting] = useState(false);
  const [gpuInfo, setGpuInfo] = useState<GpuInfo | null>(null);
  const [platformState, setPlatformState] = useState<{
    platform: PlatformInfo;
    autoTier: MobileTier;
    effectiveTier: MobileTier;
    profile: RenderProfile;
  }>(() => {
    const platform = detectBrowserPlatform();
    const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const height = typeof window !== 'undefined' ? window.innerHeight : 720;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const gpuProbe = platform.isMobile ? probeMobileGpuRendererSync() : { isSoftwareGpu: false };
    const autoTier: MobileTier = platform.isMobile
      ? classifyMobileTier(readMobileHardwareSpecs(gpuProbe.rendererName, gpuProbe.isSoftwareGpu))
      : 'high';
    return {
      platform,
      autoTier,
      effectiveTier: autoTier,
      profile: resolveRenderProfile({
        platform,
        mobileTier: autoTier,
        containerWidth: width,
        containerHeight: height,
        devicePixelRatio: dpr,
        isSoftwareGl: Boolean(gpuProbe.isSoftwareGpu),
        mobile60fps: Boolean(settings.mobile60fps),
      }),
    };
  });
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => isFullscreenActive());

  const startTransitioningRef = useRef(false);
  const transitionTimersRef = useRef<number[]>([]);
  const initialSettingsRef = useRef(settings);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const desktopEffectsBackupRef = useRef<DesktopEffectsSnapshot | null>(loadSavedDesktopBackup());

  useEffect(() => {
    const updateFullscreen = () => setIsFullscreen(isFullscreenActive());
    updateFullscreen();
    document.addEventListener('fullscreenchange', updateFullscreen);
    document.addEventListener('webkitfullscreenchange', updateFullscreen);

    // On mobile, engage notch-safe fullscreen + landscape automatically on launch
    // (succeeds immediately inside installed PWAs/APKs) and retry once on the first
    // user tap/pointer gesture so mobile browsers also lock into landscape without a blocking prompt.
    let cleanupGesture: (() => void) | null = null;
    if (platformState.platform.isMobile) {
      tryEnterFullscreenAndLandscape();

      const onFirstGesture = () => {
        if (!isFullscreenActive()) {
          tryEnterFullscreenAndLandscape();
        }
        cleanupGesture?.();
      };

      const opts: AddEventListenerOptions = { capture: true, passive: true };
      window.addEventListener('pointerdown', onFirstGesture, opts);
      window.addEventListener('touchstart', onFirstGesture, opts);
      cleanupGesture = () => {
        window.removeEventListener('pointerdown', onFirstGesture, opts);
        window.removeEventListener('touchstart', onFirstGesture, opts);
        cleanupGesture = null;
      };
    }

    return () => {
      document.removeEventListener('fullscreenchange', updateFullscreen);
      document.removeEventListener('webkitfullscreenchange', updateFullscreen);
      cleanupGesture?.();
    };
  }, [platformState.platform.isMobile]);

  const handleToggleFullscreen = useCallback(() => {
    toggleFullscreen();
  }, []);

  // Global tactile WebAudio UI click/hover SFX & first-gesture AudioContext unlock (PC & Mobile)
  useEffect(() => {
    const interactiveSelector =
      'button, [role="button"], select, input[type="range"], input[type="checkbox"], input[type="color"], a[href]';
    const confirmRegex =
      /\b(play|start|launch|race|free roam|mountain pass|buggy|trophy|truck|expedition|van|dirt bike|desert bike|resume|retry|again)\b/i;

    const findInteractive = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null;
      const el = target.closest(interactiveSelector);
      if (!(el instanceof HTMLElement)) return null;
      if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') {
        return null;
      }
      return el;
    };

    const onPointerEnter = (e: PointerEvent) => {
      // Strictly PC mouse hover so mobile touch taps never double-trigger
      if (e.pointerType !== 'mouse') return;
      if (!findInteractive(e.target)) return;
      engineRef.current?.playUiHover();
    };

    const onPointerDown = (e: PointerEvent) => {
      // Auto-unlock AudioContext on first tap/click anywhere (including title screen cutscene)
      engineRef.current?.unlockAudio();
      const el = findInteractive(e.target);
      if (!el) return;
      const hint = el.getAttribute('data-ui-sound');
      const label = `${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''} ${el.title ?? ''}`;
      if (hint === 'confirm' || confirmRegex.test(label)) {
        engineRef.current?.playUiConfirm();
      } else {
        engineRef.current?.playUiClick();
      }
    };

    const onKeyDown = () => {
      engineRef.current?.unlockAudio();
    };

    document.addEventListener('pointerenter', onPointerEnter, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.removeEventListener('pointerenter', onPointerEnter, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new CanyonGameEngine(container, initialSettingsRef.current, {
      onHudUpdate: (snapshot) => setHud(snapshot),
      onGameOver: (runSummary) => setSummary(runSummary),
      onTitleFade: (opacity) => setTitleFade(opacity),
      onFpsUpdate: (stats) => {
        if (fpsSpanRef.current) {
          fpsSpanRef.current.textContent = formatPrimaryFpsLabel(stats);
        }
        if (fpsWorkMsRef.current) {
          fpsWorkMsRef.current.textContent = `${stats.workMs.toFixed(1)} ms`;
        }
        if (fpsLowRef.current) {
          fpsLowRef.current.textContent = `1% Low ${stats.onePercentLowFps} FPS`;
        }
        if (fpsDrawsRef.current) {
          fpsDrawsRef.current.textContent = `${stats.drawCalls} draws`;
        }
      },
      onGpuInfoUpdate: (info) => {
        setGpuInfo(info);
      },
      onPlatformUpdate: (info) => {
        setPlatformState(info);
      },
    });
    engineRef.current = engine;

    const mp = new MultiplayerManager({
      onRemotePlayerUpdate: (player) => {
        engineRef.current?.updateRemotePlayer(player);
      },
      onRemotePlayerLeave: (id) => {
        engineRef.current?.removeRemotePlayer(id);
      },
      onPlayerCountChange: (count) => {
        setMultiplayerInfo((prev) => (prev ? { ...prev, playerCount: count } : null));
      },
      onError: (msg) => {
        setMultiplayerError(msg);
        setIsConnecting(false);
        setMultiplayerStatus(null);
      },
    });

    mp.setLocalTransformGetter(() => {
      return (
        engineRef.current?.getLocalTransform(currentUsernameRef.current) ?? {
          id: 'local',
          username: currentUsernameRef.current,
          modelTier: 'low',
          vehicleType: 'buggy',
          liveryId: 'amber',
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          pitch: 0,
          roll: 0,
          speed: 0,
          steerAngle: 0,
          bounce: 0,
          groundClearance: 0,
          isBoosting: false,
          isBraking: false,
        }
      );
    });

    multiplayerRef.current = mp;

    return () => {
      transitionTimersRef.current.forEach((id) => window.clearTimeout(id));
      transitionTimersRef.current = [];
      mp.leave();
      multiplayerRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSettings = useCallback((partial: Partial<GameSettings>) => {
    const prev = settingsRef.current;
    let preparedPartial = partial;
    if (partial.mobile60fps === true && !prev.mobile60fps) {
      const snapshot: DesktopEffectsSnapshot = {
        betterReflections: Boolean(prev.betterReflections),
        foliage3d: Boolean(prev.foliage3d),
        hybridRtPipeline: Boolean(prev.hybridRtPipeline),
      };
      desktopEffectsBackupRef.current = snapshot;
      try {
        localStorage.setItem(STORAGE_DESKTOP_BACKUP, JSON.stringify(snapshot));
      } catch {
        // ignore storage restrictions
      }
    } else if (partial.mobile60fps === false && prev.mobile60fps) {
      const backup = desktopEffectsBackupRef.current;
      preparedPartial = {
        ...partial,
        betterReflections:
          partial.betterReflections !== undefined
            ? partial.betterReflections
            : (backup?.betterReflections ?? true),
        foliage3d:
          partial.foliage3d !== undefined
            ? partial.foliage3d
            : (backup?.foliage3d ?? true),
        hybridRtPipeline:
          partial.hybridRtPipeline !== undefined
            ? partial.hybridRtPipeline
            : (backup?.hybridRtPipeline ?? Boolean(prev.hybridRtPipeline)),
      };
    }
    const exclusivePatch = applyMutualExclusivity(prev, preparedPartial);
    if (exclusivePatch.customColor !== undefined) {
      exclusivePatch.customColor = normalizeHexColor(exclusivePatch.customColor, prev.customColor);
    }
    const next = { ...prev, ...exclusivePatch };
    settingsRef.current = next;
    if (!next.mobile60fps) {
      const snapshot: DesktopEffectsSnapshot = {
        betterReflections: Boolean(next.betterReflections),
        foliage3d: Boolean(next.foliage3d),
        hybridRtPipeline: Boolean(next.hybridRtPipeline),
      };
      desktopEffectsBackupRef.current = snapshot;
      try {
        localStorage.setItem(STORAGE_DESKTOP_BACKUP, JSON.stringify(snapshot));
      } catch {
        // ignore storage restrictions
      }
    }
    try {
      localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(next));
      if (exclusivePatch.customColor !== undefined) {
        localStorage.setItem(STORAGE_CUSTOM_COLOR, next.customColor);
      }
    } catch {
      // ignore storage restrictions
    }
    setSettings(next);
    engineRef.current?.updateSettings(exclusivePatch);
  }, []);

  const handleStart = useCallback(() => {
    setSummary(null);
    engineRef.current?.startGame(undefined, hud.gameMode);
  }, [hud.gameMode]);

  const handleStartFromTitle = useCallback(
    (mode: GameMode) => {
      if (startTransitioningRef.current) return;
      startTransitioningRef.current = true;
      if (platformState.platform.isMobile) {
        tryEnterFullscreenAndLandscape();
      }

      const modeSettings: Partial<GameSettings> =
        mode === 'no-collision'
          ? { noCollision: true, unlimitedNitro: false, sandstorm: false }
          : mode === 'rush-hour'
            ? { noCollision: true, unlimitedNitro: true, sandstorm: false }
            : mode === 'weather-hazard'
              ? { noCollision: true, unlimitedNitro: false, sandstorm: true }
              : { noCollision: false, unlimitedNitro: false, sandstorm: false };
      updateSettings(modeSettings);

      setFadeActive(true);
      setStartFade(1);

      const swapTimer = window.setTimeout(() => {
        setSummary(null);
        setTitleFade(0);
        engineRef.current?.startGame(undefined, mode);

        const revealTimer = window.setTimeout(() => {
          setStartFade(0);
          const doneTimer = window.setTimeout(() => {
            setFadeActive(false);
            startTransitioningRef.current = false;
          }, 580);
          transitionTimersRef.current.push(doneTimer);
        }, 110);
        transitionTimersRef.current.push(revealTimer);
      }, 460);
      transitionTimersRef.current.push(swapTimer);
    },
    [platformState.platform.isMobile, updateSettings]
  );

  const handlePause = useCallback(() => {
    engineRef.current?.pauseGame();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeGame();
  }, []);

  const handleQuitToTitle = useCallback(() => {
    setSummary(null);
    multiplayerRef.current?.leave();
    setMultiplayerInfo(null);
    setMultiplayerStatus(null);
    setMultiplayerError(null);
    setIsConnecting(false);
    engineRef.current?.quitToTitle();
  }, []);

  const handleCreateRoom = useCallback(
    (username: string, mode: 'endless' | 'free-roam' | 'mountain-pass' = 'endless') => {
      currentUsernameRef.current = username;
      setIsConnecting(true);
      setMultiplayerStatus('Initializing room on PeerJS cloud...');
      setMultiplayerError(null);

      multiplayerRef.current
        ?.createRoom(username, mode)
        .then((roomCode) => {
          setMultiplayerInfo({
            isHost: true,
            roomCode,
            playerCount: 1,
            gameMode: mode,
          });
          setIsConnecting(false);
          setMultiplayerStatus(null);

          // Spawn host into game world
          setSummary(null);
          setTitleFade(0);
          const targetMode: GameMode =
            mode === 'free-roam'
              ? 'free-roam'
              : mode === 'mountain-pass'
                ? 'mountain-pass'
                : 'normal';
          engineRef.current?.startGame(undefined, targetMode);
        })
        .catch((err: any) => {
          setIsConnecting(false);
          setMultiplayerStatus(null);
          setMultiplayerError(err.message || 'Failed to create room. Please try again.');
        });
    },
    []
  );

  const handleJoinRoom = useCallback(
    (username: string, code: string) => {
      currentUsernameRef.current = username;
      setIsConnecting(true);
      setMultiplayerStatus(`Connecting to room ${code}...`);
      setMultiplayerError(null);

      multiplayerRef.current
        ?.joinRoom(
          username,
          code,
          settings.modelTier,
          settings.liveryId,
          settings.liveryId === CUSTOM_LIVERY_ID ? settings.customColor : undefined,
          settings.vehicleType
        )
        .then((result) => {
          const hostData = result.hostData;
          const isFreeRoam = result.gameMode === 'free-roam';
          const isMountainPass = result.gameMode === 'mountain-pass';
          const targetMode: GameMode = isFreeRoam
            ? 'free-roam'
            : isMountainPass
              ? 'mountain-pass'
              : 'normal';
          setMultiplayerInfo({
            isHost: false,
            roomCode: code,
            playerCount: 2 + result.otherPlayers.length,
            gameMode: result.gameMode,
          });
          setIsConnecting(false);
          setMultiplayerStatus(null);

          // Spawn joining player right next to the host with safe offset
          const offsetSide = (Math.random() > 0.5 ? 1 : -1) * 3.8;
          const spawnX = hostData.x + offsetSide;
          const spawnZ = hostData.z - 3.2;
          const groundY = isFreeRoam
            ? freeRoamGroundHeight(spawnX, spawnZ)
            : isMountainPass
              ? mountainPassGroundHeight(spawnX, spawnZ)
              : groundHeightAt(spawnX, spawnZ);
          const spawnY = Math.max(hostData.y, groundY);

          setSummary(null);
          setTitleFade(0);
          engineRef.current?.startGame(
            {
              x: spawnX,
              y: spawnY,
              z: spawnZ,
              speed: hostData.speed,
              distance: Math.abs(spawnZ),
            },
            targetMode
          );
        })
        .catch((err: any) => {
          setIsConnecting(false);
          setMultiplayerStatus(null);
          setMultiplayerError(err.message || 'Connection failed. Room not found or host unreachable.');
        });
    },
    [settings.modelTier, settings.vehicleType, settings.liveryId, settings.customColor]
  );

  const handleCycleCamera = useCallback(() => {
    const mode = engineRef.current?.cycleCamera();
    if (mode) {
      const next = { ...settingsRef.current, cameraMode: mode };
      settingsRef.current = next;
      try {
        localStorage.setItem(STORAGE_SETTINGS, JSON.stringify(next));
      } catch {
        // ignore
      }
      setSettings(next);
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    updateSettings({ muted: !settings.muted });
  }, [settings.muted, updateSettings]);

  const handleToggleAutoSteer = useCallback(() => {
    updateSettings({ autoSteer: !settings.autoSteer });
  }, [settings.autoSteer, updateSettings]);

  const handleTouchControl = useCallback(
    (steer: number, boost: boolean, accelerate = false, brake = false) => {
      engineRef.current?.setTouchControls(steer, boost, accelerate, brake);
    },
    []
  );

  return (
    <main className="fixed inset-0 h-full w-full overflow-hidden bg-[#c98c57]">
      {showSplash && <SplashIntro muted={settings.muted} onComplete={() => setShowSplash(false)} />}
      {/* Dedicated isolated WebGL canvas container extending edge-to-edge under notches */}
      <div ref={mountRef} className="fixed inset-0 h-full w-full" />

      {/* Graceful fallback if WebGL fails */}
      {hud.webglError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#23160d] p-6 text-center">
          <div className="max-w-sm rounded-2xl border border-amber-200/20 bg-black/50 p-6">
            <h1 className="font-display text-2xl font-bold text-amber-50">Redline Canyon</h1>
            <p className="mt-2 text-sm text-amber-100/80">{hud.webglError}</p>
          </div>
        </div>
      )}

      {!hud.webglError && hud.phase === 'title' && (
        <TitleOverlay
          bestDistance={hud.bestDistance}
          bestScore={hud.bestScore}
          liveryId={settings.liveryId}
          customColor={settings.customColor}
          modelTier={settings.modelTier}
          vehicleType={settings.vehicleType}
          muted={settings.muted}
          settings={settings}
          platform={platformState.platform}
          gpuInfo={gpuInfo}
          mobileAutoTier={platformState.autoTier}
          onStartMode={(mode) => {
            engineRef.current?.setShowroomMode(false);
            handleStartFromTitle(mode);
          }}
          onSelectLivery={(liveryId) => updateSettings({ liveryId })}
          onSelectCustomColor={(customColor) =>
            updateSettings({ liveryId: CUSTOM_LIVERY_ID, customColor })
          }
          onSelectModelTier={(modelTier) => updateSettings({ modelTier })}
          onSelectVehicle={(vehicleType, modelTier) => updateSettings({ vehicleType, modelTier })}
          onSetShowroomMode={(active) => engineRef.current?.setShowroomMode(active)}
          onSetShowroomAutoSpin={(active) => engineRef.current?.setShowroomAutoSpin(active)}
          onResetShowroomCamera={() => engineRef.current?.resetShowroomCamera()}
          onToggleMute={handleToggleMute}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onUpdateSettings={updateSettings}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          multiplayerStatus={multiplayerStatus}
          multiplayerError={multiplayerError}
          isConnecting={isConnecting}
        />
      )}

      {!hud.webglError && (hud.phase === 'playing' || hud.phase === 'paused') && (
        <HudOverlay
          hud={hud}
          isMobile={platformState.platform.isMobile}
          multiplayerInfo={multiplayerInfo}
          otherPlayers={multiplayerRef.current?.getKnownPlayers() ?? []}
          onPause={handlePause}
          onToggleMute={handleToggleMute}
          onCycleCamera={handleCycleCamera}
          onToggleAutoSteer={handleToggleAutoSteer}
          onTouchControl={handleTouchControl}
        />
      )}

      {!hud.webglError && hud.phase === 'paused' && (
        <PauseModal
          distance={hud.distance}
          score={hud.score}
          overtakes={hud.overtakes}
          settings={settings}
          platform={platformState.platform}
          gpuInfo={gpuInfo}
          mobileAutoTier={platformState.autoTier}
          gameMode={hud.gameMode}
          onResume={handleResume}
          onRestart={handleStart}
          onQuitToTitle={handleQuitToTitle}
          onUpdateSettings={updateSettings}
        />
      )}

      {!hud.webglError && hud.phase === 'gameover' && summary && (
        <GameOverModal
          summary={summary}
          onRestart={handleStart}
          onQuitToTitle={handleQuitToTitle}
        />
      )}

      {!hud.webglError && settings.showFps && (
        <div
          data-testid="fps-counter"
          aria-label="True engine FPS, frame time, 1% low, draw calls, platform, and GPU info"
          className={`pointer-events-none fixed z-[60] max-w-[min(340px,74vw)] rounded-lg border px-2.5 py-1.5 text-right shadow-[0_4px_14px_rgba(0,0,0,0.45)] ${
            hud.phase === 'title'
              ? 'safe-fps-pos-title'
              : hud.phase === 'gameover'
                ? 'safe-fps-pos-gameover'
                : 'safe-fps-pos-playing'
          }`}
          style={{
            backgroundColor: 'rgba(18, 12, 8, 0.82)',
            borderColor: 'rgba(255, 224, 184, 0.22)',
          }}
        >
          <div className="flex items-center justify-end gap-2 font-display text-xs font-bold tracking-wide text-amber-200 tabular-nums">
            <span ref={fpsSpanRef}>-- FPS</span>
            {platformState.profile.mobile60fps ? (
              <span
                data-testid="fps-mobile-tier"
                className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-emerald-300"
              >
                60 FPS Mobile
              </span>
            ) : platformState.platform.isMobile ? (
              <span
                data-testid="fps-mobile-tier"
                className="rounded bg-amber-500/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-amber-300/95"
              >
                {platformState.effectiveTier === 'low' ? 'Low-End 720p' : 'High-End 1080p'}
              </span>
            ) : (
              gpuInfo && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                  {gpuInfo.powerPreference === 'high-performance' ? 'dGPU' : 'iGPU'}
                </span>
              )
            )}
          </div>
          <div className="mt-0.5 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 font-sans text-[10px] font-semibold leading-tight text-amber-100/90 tabular-nums">
            <span ref={fpsWorkMsRef}>-- ms</span>
            <span aria-hidden="true" className="text-amber-300/40">·</span>
            <span ref={fpsLowRef}>1% Low -- FPS</span>
            <span aria-hidden="true" className="text-amber-300/40">·</span>
            <span ref={fpsDrawsRef}>-- draws</span>
          </div>
          <div
            data-testid="fps-platform-label"
            className="mt-0.5 font-sans text-[10px] font-semibold leading-tight text-amber-200/85"
          >
            {platformState.platform.label}
            {platformState.platform.isMobile
              ? ` · ${platformState.profile.width}×${platformState.profile.height}`
              : ''}
          </div>
          {gpuInfo && (
            <div
              data-testid="fps-gpu-name"
              title={gpuInfo.rendererName}
              className="mt-0.5 truncate font-sans text-[10px] font-medium leading-tight text-amber-100/75"
            >
              {gpuInfo.rendererName}
              {gpuInfo.isFallback ? ' (Fallback)' : ''}
            </div>
          )}
        </div>
      )}

      {/* Smooth black cinema curtain for title cutscene loop & Start Race fade transition */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50 bg-black"
        style={{
          opacity: Math.max(startFade, hud.phase === 'title' ? titleFade : 0),
          transition: fadeActive
            ? startFade > 0
              ? 'opacity 440ms ease-in'
              : 'opacity 560ms ease-out'
            : 'opacity 120ms linear',
        }}
      />
    </main>
  );
}
