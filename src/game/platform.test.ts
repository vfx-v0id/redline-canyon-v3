import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGraphicsPresetPatch,
  classifyMobileTier,
  detectPlatformInfo,
  resolveEffectiveMobileTier,
  resolveRenderProfile,
} from './platform.ts';

test('detectPlatformInfo distinguishes Electron .exe, desktop browser, Android APK/Capacitor, and mobile browser', () => {
  const electronPc = detectPlatformInfo({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Electron/31.0.0 Chrome/126.0.0.0 Safari/537.36',
    hasElectron: true,
  });
  assert.equal(electronPc.kind, 'pc-electron');
  assert.equal(electronPc.isMobile, false);

  const desktopBrowser = detectPlatformInfo({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
    maxTouchPoints: 0,
  });
  assert.equal(desktopBrowser.kind, 'pc-browser');
  assert.equal(desktopBrowser.isMobile, false);

  const androidApk = detectPlatformInfo({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 Version/4.0 Chrome/124.0.0.0 Mobile Safari/537.36',
    hasCapacitorNative: true,
    capacitorPlatform: 'android',
  });
  assert.equal(androidApk.kind, 'mobile-apk');
  assert.equal(androidApk.isMobile, true);

  const mobileBrowser = detectPlatformInfo({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1',
    maxTouchPoints: 5,
    coarsePointer: true,
    screenWidth: 390,
    screenHeight: 844,
  });
  assert.equal(mobileBrowser.kind, 'mobile-browser');
  assert.equal(mobileBrowser.isMobile, true);
});

test('classifyMobileTier marks <=4 cores, <=4GB RAM, or entry-level GPU as Low-End and flagship hardware as High-End', () => {
  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 4,
      deviceMemory: 8,
      gpuRendererName: 'Adreno (TM) 740',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 4,
      gpuRendererName: 'Mali-G78',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 6,
      gpuRendererName: 'Adreno (TM) 530',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 6,
      gpuRendererName: 'Adreno (TM) 610',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 6,
      gpuRendererName: 'Mali-G57 MC2',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 6,
      gpuRendererName: 'Mali-G72 MP3',
    }),
    'low'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 8,
      gpuRendererName: 'Mali-G78',
      isSoftwareGpu: false,
    }),
    'high'
  );

  assert.equal(
    classifyMobileTier({
      hardwareConcurrency: 8,
      deviceMemory: 8,
      gpuRendererName: 'Adreno (TM) 750',
      isSoftwareGpu: false,
    }),
    'high'
  );

  assert.equal(resolveEffectiveMobileTier('low', 'high'), 'high');
  assert.equal(resolveEffectiveMobileTier('high', 'low'), 'low');
  assert.equal(resolveEffectiveMobileTier('low', 'auto'), 'low');
});

test('resolveRenderProfile enforces 720p + lower shadow maps on Low-End Mobile, 1080p on High-End Mobile, and native resolution on PC', () => {
  const pcProfile = resolveRenderProfile({
    platform: { kind: 'pc-browser', isMobile: false, label: 'PC (Desktop Browser)' },
    mobileTier: 'high',
    containerWidth: 2560,
    containerHeight: 1440,
    devicePixelRatio: 1.5,
    isSoftwareGl: false,
  });
  assert.equal(pcProfile.width, 2560);
  assert.equal(pcProfile.height, 1440);
  assert.deepEqual(pcProfile.shadowMapSizes, [2048, 1024, 512]);
  assert.equal(pcProfile.fullVisualEffects, true);

  const lowMobile = resolveRenderProfile({
    platform: { kind: 'mobile-apk', isMobile: true, label: 'Mobile (Android APK)' },
    mobileTier: 'low',
    containerWidth: 915,
    containerHeight: 412,
    devicePixelRatio: 3,
    isSoftwareGl: false,
  });
  assert.equal(lowMobile.width, 1280);
  assert.equal(lowMobile.height, 720);
  assert.equal(lowMobile.pixelRatio, 1);
  assert.deepEqual(lowMobile.shadowMapSizes, [1024, 512, 256]);
  assert.equal(lowMobile.fullVisualEffects, false);

  const mobile60HighDpi = resolveRenderProfile({
    platform: { kind: 'mobile-apk', isMobile: true, label: 'Mobile (Android APK)' },
    mobileTier: 'low',
    containerWidth: 915,
    containerHeight: 412,
    devicePixelRatio: 3,
    isSoftwareGl: false,
    mobile60fps: true,
  });
  assert.equal(mobile60HighDpi.pixelRatio, 0.85);

  const mobile60LowDpi = resolveRenderProfile({
    platform: { kind: 'mobile-browser', isMobile: true, label: 'Mobile (Browser)' },
    mobileTier: 'low',
    containerWidth: 800,
    containerHeight: 360,
    devicePixelRatio: 1,
    isSoftwareGl: false,
    mobile60fps: true,
  });
  assert.equal(mobile60LowDpi.pixelRatio, 1);

  const highMobile = resolveRenderProfile({
    platform: { kind: 'mobile-browser', isMobile: true, label: 'Mobile (Browser)' },
    mobileTier: 'high',
    containerWidth: 932,
    containerHeight: 430,
    devicePixelRatio: 3,
    isSoftwareGl: false,
  });
  assert.equal(highMobile.width, 1920);
  assert.equal(highMobile.height, 1080);
  assert.equal(highMobile.pixelRatio, 1);
  assert.deepEqual(highMobile.shadowMapSizes, [2048, 1024, 512]);
  assert.equal(highMobile.fullVisualEffects, true);
});

test('buildGraphicsPresetPatch disables heavy effects in mobile-60fps and restores saved Desktop effects on return', () => {
  const mobilePatch = buildGraphicsPresetPatch('mobile-60fps');
  assert.equal(mobilePatch.mobile60fps, true);
  assert.equal(mobilePatch.mobileQualityOverride, 'mobile-60fps');
  assert.equal(mobilePatch.betterReflections, false);
  assert.equal(mobilePatch.foliage3d, false);
  assert.equal(mobilePatch.hybridRtPipeline, false);

  const desktopRestorePatch = buildGraphicsPresetPatch('desktop', {
    betterReflections: true,
    foliage3d: true,
    hybridRtPipeline: true,
  });
  assert.equal(desktopRestorePatch.mobile60fps, false);
  assert.equal(desktopRestorePatch.mobileQualityOverride, 'high');
  assert.equal(desktopRestorePatch.betterReflections, true);
  assert.equal(desktopRestorePatch.foliage3d, true);
  assert.equal(desktopRestorePatch.hybridRtPipeline, true);

  const plainDesktopPatch = buildGraphicsPresetPatch('desktop');
  assert.equal(plainDesktopPatch.mobile60fps, false);
  assert.equal(plainDesktopPatch.betterReflections, undefined);
  assert.equal(plainDesktopPatch.foliage3d, undefined);
  assert.equal(plainDesktopPatch.hybridRtPipeline, undefined);
});

