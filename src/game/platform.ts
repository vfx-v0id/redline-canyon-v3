export type PlatformKind = 'pc-electron' | 'pc-browser' | 'mobile-apk' | 'mobile-browser';
export type MobileTier = 'low' | 'high';
export type MobileQualityOverride = 'auto' | 'mobile-60fps' | 'low' | 'high';
export type GraphicsPresetId = 'desktop' | 'mobile-60fps';

export const MOBILE_60FPS_FOLIAGE_CULL_DIST = 120;
export const MOBILE_60FPS_TEXTURE_SIZE = 512;
export const MOBILE_60FPS_ANISOTROPY = 2;
export const MOBILE_60FPS_DRS_MIN = 0.75;
export const MOBILE_60FPS_DRS_MAX = 1.0;
export const MOBILE_60FPS_DRS_STEP = 0.1;
export const MOBILE_60FPS_DRS_DOWN_FPS = 52;
export const MOBILE_60FPS_DRS_UP_FPS = 58;

export interface PlatformDetectionInput {
  userAgent?: string;
  userAgentDataMobile?: boolean;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  protocol?: string;
  hasElectron?: boolean;
  hasCapacitorNative?: boolean;
  capacitorPlatform?: string;
  hasAndroidBridge?: boolean;
}

export interface PlatformInfo {
  kind: PlatformKind;
  isMobile: boolean;
  label: string;
}

export interface MobileHardwareSpecs {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  gpuRendererName?: string;
  isSoftwareGpu?: boolean;
}

export interface RenderProfile {
  isMobile: boolean;
  tier: MobileTier | 'desktop';
  width: number;
  height: number;
  pixelRatio: number;
  shadowMapSizes: [number, number, number];
  fullVisualEffects: boolean;
  resolutionLabel: string;
  mobile60fps?: boolean;
  shadowsEnabled?: boolean;
  foliageCullDistance?: number;
  textureSize?: number;
  anisotropyCap?: number;
}

const MOBILE_UA_RE = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile/i;
const ANDROID_WEBVIEW_RE = /; wv\)|Version\/\d+\.\d+.*Mobile|Capacitor/i;
const LOW_END_MOBILE_GPU_RE =
  /(?:Adreno\s*(?:\(TM\)\s*)?(?:3\d\d|4\d\d|5\d\d|61\d)|Mali-(?:G3\d|G5\d|G7[012]|T[678]\d\d|4\d\d)|PowerVR\s*(?:GE|GM|SGX))/i;

export function detectPlatformInfo(input: PlatformDetectionInput): PlatformInfo {
  const ua = String(input.userAgent ?? '');
  const protocol = String(input.protocol ?? '');
  const hasElectron = Boolean(input.hasElectron) || /Electron/i.test(ua);

  if (hasElectron) {
    return {
      kind: 'pc-electron',
      isMobile: false,
      label: 'PC (Electron .exe)',
    };
  }

  const isCapacitorAndroid =
    Boolean(input.hasCapacitorNative) ||
    input.capacitorPlatform === 'android' ||
    input.capacitorPlatform === 'ios' ||
    protocol === 'capacitor:';
  const isAndroidWebView =
    /Android/i.test(ua) &&
    (ANDROID_WEBVIEW_RE.test(ua) || protocol === 'file:' || Boolean(input.hasAndroidBridge));

  if (isCapacitorAndroid || isAndroidWebView) {
    return {
      kind: 'mobile-apk',
      isMobile: true,
      label: 'Mobile (Android APK)',
    };
  }

  const hasMobileUa = MOBILE_UA_RE.test(ua) || Boolean(input.userAgentDataMobile);
  const maxDim = Math.max(input.screenWidth ?? 0, input.screenHeight ?? 0);
  const hasCoarseTouchOnly =
    Boolean(input.coarsePointer) &&
    (input.maxTouchPoints ?? 0) > 1 &&
    maxDim > 0 &&
    maxDim <= 1366;

  if (hasMobileUa || hasCoarseTouchOnly) {
    return {
      kind: 'mobile-browser',
      isMobile: true,
      label: 'Mobile (Browser)',
    };
  }

  return {
    kind: 'pc-browser',
    isMobile: false,
    label: 'PC (Desktop Browser)',
  };
}

export function detectBrowserPlatform(): PlatformInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { kind: 'pc-browser', isMobile: false, label: 'PC (Desktop Browser)' };
  }

  const win = window as unknown as {
    process?: { versions?: { electron?: string } };
    electronAPI?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    Android?: unknown;
  };
  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean };
  };

  let coarsePointer = false;
  try {
    coarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  } catch {
    coarsePointer = false;
  }

  return detectPlatformInfo({
    userAgent: navigator.userAgent,
    userAgentDataMobile: nav.userAgentData?.mobile,
    maxTouchPoints: navigator.maxTouchPoints,
    coarsePointer,
    screenWidth: window.screen?.width ?? window.innerWidth,
    screenHeight: window.screen?.height ?? window.innerHeight,
    protocol: window.location?.protocol,
    hasElectron: Boolean(win.process?.versions?.electron || win.electronAPI),
    hasCapacitorNative: Boolean(win.Capacitor?.isNativePlatform?.()),
    capacitorPlatform: win.Capacitor?.getPlatform?.(),
    hasAndroidBridge: Boolean(win.Android),
  });
}

export function probeMobileGpuRendererSync(): {
  rendererName?: string;
  isSoftwareGpu: boolean;
} {
  if (typeof document === 'undefined') {
    return { isSoftwareGpu: false };
  }
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      return { isSoftwareGpu: true };
    }
    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = debugExt
      ? String(gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const isSoftwareGpu = /SwiftShader|llvmpipe|softpipe|Software/i.test(rendererName);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      rendererName: rendererName || undefined,
      isSoftwareGpu,
    };
  } catch {
    return { isSoftwareGpu: false };
  }
}

export function readMobileHardwareSpecs(
  gpuRendererName?: string,
  isSoftwareGpu?: boolean
): MobileHardwareSpecs {
  if (typeof navigator === 'undefined') {
    return { gpuRendererName, isSoftwareGpu };
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    hardwareConcurrency:
      typeof nav.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : undefined,
    deviceMemory: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    gpuRendererName,
    isSoftwareGpu,
  };
}

export function classifyMobileTier(specs: MobileHardwareSpecs): MobileTier {
  if (typeof specs.hardwareConcurrency === 'number' && specs.hardwareConcurrency <= 4) {
    return 'low';
  }
  if (typeof specs.deviceMemory === 'number' && specs.deviceMemory <= 4) {
    return 'low';
  }
  if (specs.isSoftwareGpu) {
    return 'low';
  }
  if (specs.gpuRendererName && LOW_END_MOBILE_GPU_RE.test(specs.gpuRendererName)) {
    return 'low';
  }
  return 'high';
}

export function resolveEffectiveMobileTier(
  autoTier: MobileTier,
  override: MobileQualityOverride = 'auto'
): MobileTier {
  if (override === 'mobile-60fps') {
    return 'low';
  }
  if (override === 'low' || override === 'high') {
    return override;
  }
  return autoTier;
}

export interface DesktopEffectsSnapshot {
  betterReflections: boolean;
  foliage3d: boolean;
  hybridRtPipeline: boolean;
}

export function buildGraphicsPresetPatch(
  preset: GraphicsPresetId,
  desktopSnapshot?: Partial<DesktopEffectsSnapshot>
): {
  mobile60fps: boolean;
  mobileQualityOverride: MobileQualityOverride;
  betterReflections?: boolean;
  foliage3d?: boolean;
  hybridRtPipeline?: boolean;
} {
  if (preset === 'mobile-60fps') {
    return {
      mobile60fps: true,
      mobileQualityOverride: 'mobile-60fps',
      betterReflections: false,
      foliage3d: false,
      hybridRtPipeline: false,
    };
  }
  const patch: {
    mobile60fps: boolean;
    mobileQualityOverride: MobileQualityOverride;
    betterReflections?: boolean;
    foliage3d?: boolean;
    hybridRtPipeline?: boolean;
  } = {
    mobile60fps: false,
    mobileQualityOverride: 'high',
  };
  if (desktopSnapshot) {
    if (desktopSnapshot.betterReflections !== undefined) {
      patch.betterReflections = desktopSnapshot.betterReflections;
    }
    if (desktopSnapshot.foliage3d !== undefined) {
      patch.foliage3d = desktopSnapshot.foliage3d;
    }
    if (desktopSnapshot.hybridRtPipeline !== undefined) {
      patch.hybridRtPipeline = desktopSnapshot.hybridRtPipeline;
    }
  }
  return patch;
}

export function resolveRenderProfile(params: {
  platform: PlatformInfo;
  mobileTier: MobileTier;
  containerWidth: number;
  containerHeight: number;
  devicePixelRatio: number;
  isSoftwareGl: boolean;
  mobile60fps?: boolean;
}): RenderProfile {
  const {
    platform,
    mobileTier,
    containerWidth,
    containerHeight,
    devicePixelRatio,
    isSoftwareGl,
    mobile60fps,
  } = params;

  if (mobile60fps) {
    const baseW = Math.max(1, Math.round(containerWidth));
    const baseH = Math.max(1, Math.round(containerHeight));
    const cappedW = platform.isMobile ? Math.min(baseW, 1280) : baseW;
    const cappedH = platform.isMobile ? Math.min(baseH, 720) : baseH;
    const mobile60Dpr = platform.isMobile && (devicePixelRatio || 1) >= 2 ? 0.85 : MOBILE_60FPS_DRS_MAX;
    return {
      isMobile: platform.isMobile,
      tier: 'low',
      width: platform.isMobile ? 1280 : cappedW,
      height: platform.isMobile ? 720 : cappedH,
      pixelRatio: mobile60Dpr,
      shadowMapSizes: [512, 256, 256],
      fullVisualEffects: false,
      resolutionLabel: `60 FPS Mobile (${mobile60Dpr.toFixed(2)}x DRS)`,
      mobile60fps: true,
      shadowsEnabled: false,
      foliageCullDistance: MOBILE_60FPS_FOLIAGE_CULL_DIST,
      textureSize: MOBILE_60FPS_TEXTURE_SIZE,
      anisotropyCap: MOBILE_60FPS_ANISOTROPY,
    };
  }

  if (!platform.isMobile) {
    return {
      isMobile: false,
      tier: 'desktop',
      width: Math.max(1, Math.round(containerWidth)),
      height: Math.max(1, Math.round(containerHeight)),
      pixelRatio: isSoftwareGl ? 1 : Math.min(devicePixelRatio || 1, 2),
      shadowMapSizes: [2048, 1024, 512],
      fullVisualEffects: true,
      resolutionLabel: 'Native Desktop',
      mobile60fps: false,
      shadowsEnabled: !isSoftwareGl,
      foliageCullDistance: Infinity,
      textureSize: 2048,
      anisotropyCap: 8,
    };
  }

  if (mobileTier === 'low') {
    return {
      isMobile: true,
      tier: 'low',
      width: 1280,
      height: 720,
      pixelRatio: 1,
      shadowMapSizes: [1024, 512, 256],
      fullVisualEffects: false,
      resolutionLabel: 'Low-End 720p (1280x720)',
      mobile60fps: false,
      shadowsEnabled: false,
      foliageCullDistance: MOBILE_60FPS_FOLIAGE_CULL_DIST,
      textureSize: MOBILE_60FPS_TEXTURE_SIZE,
      anisotropyCap: MOBILE_60FPS_ANISOTROPY,
    };
  }

  return {
    isMobile: true,
    tier: 'high',
    width: 1920,
    height: 1080,
    pixelRatio: 1,
    shadowMapSizes: [2048, 1024, 512],
    fullVisualEffects: true,
    resolutionLabel: 'High-End 1080p (1920x1080)',
    mobile60fps: false,
    shadowsEnabled: !isSoftwareGl,
    foliageCullDistance: Infinity,
    textureSize: 1024,
    anisotropyCap: 4,
  };
}

export function tryLockLandscapeOrientation(): void {
  if (typeof screen === 'undefined') return;
  try {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    const maybePromise = orient?.lock?.('landscape');
    if (maybePromise && typeof maybePromise.catch === 'function') {
      maybePromise.catch(() => {
        // Ignore SecurityError / NotSupportedError when browser isn't fullscreen/APK
      });
    }
  } catch {
    // Ignore unsupported orientation lock errors
  }
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    msFullscreenElement?: Element | null;
  };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement);
}

export function isStandaloneDisplayMode(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    window.matchMedia?.('(display-mode: fullscreen)')?.matches ||
    nav.standalone === true
  );
}

export function tryEnterFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  if (isFullscreenActive()) return Promise.resolve();
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: (options?: FullscreenOptions) => Promise<void> | void;
    msRequestFullscreen?: () => Promise<void> | void;
  };
  try {
    if (typeof el.requestFullscreen === 'function') {
      const result = el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions);
      if (result && typeof result.catch === 'function') {
        return result.catch(() => {
          // Fallback without options for older Android WebViews
          try {
            const plain = el.requestFullscreen();
            if (plain && typeof plain.catch === 'function') {
              return plain.catch(() => {});
            }
          } catch {
            // ignore unsupported fullscreen errors
          }
          return undefined;
        });
      }
      return Promise.resolve();
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      const res = el.webkitRequestFullscreen();
      if (res && typeof res.catch === 'function') {
        return res.catch(() => {});
      }
      return Promise.resolve();
    }
    el.msRequestFullscreen?.();
  } catch {
    // Ignore SecurityError / NotSupportedError outside user gestures or restricted webviews
  }
  return Promise.resolve();
}

export function tryEnterFullscreenAndLandscape(): void {
  // Attempt lock immediately (works inside APKs/installed PWAs) and again after fullscreen resolves
  tryLockLandscapeOrientation();
  void tryEnterFullscreen().finally(() => {
    tryLockLandscapeOrientation();
  });
}

export function tryExitFullscreen(): void {
  if (typeof document === 'undefined' || !isFullscreenActive()) return;
  const doc = document as Document & {
    webkitExitFullscreen?: () => Promise<void> | void;
    msExitFullscreen?: () => Promise<void> | void;
  };
  try {
    if (typeof doc.exitFullscreen === 'function') {
      const res = doc.exitFullscreen();
      if (res && typeof res.catch === 'function') res.catch(() => {});
      return;
    }
    if (typeof doc.webkitExitFullscreen === 'function') {
      const res = doc.webkitExitFullscreen();
      if (res && typeof res.catch === 'function') res.catch(() => {});
      return;
    }
    doc.msExitFullscreen?.();
  } catch {
    // ignore errors
  }
}

export function toggleFullscreen(): void {
  if (isFullscreenActive()) {
    tryExitFullscreen();
  } else {
    tryEnterFullscreenAndLandscape();
  }
}


