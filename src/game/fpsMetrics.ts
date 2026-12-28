export const FPS_WORK_EMA_ALPHA = 0.08;
export const FPS_ONE_PERCENT_WINDOW = 120;

export interface FpsStatsSnapshot {
  trueFps: number;
  displayFps: number;
  workMs: number;
  onePercentLowFps: number;
  drawCalls: number;
  isVSyncCapped: boolean;
}

export interface FpsTrackerState {
  smoothedWorkMs: number;
  hasWorkSample: boolean;
  workSamples: Float32Array;
  workSampleIndex: number;
  workSampleCount: number;
  displayFrames: number;
  lastReportMs: number;
  smoothedDisplayFps: number;
  hasDisplaySample: boolean;
  lastDrawCalls: number;
}

export function createFpsTrackerState(nowMs = 0): FpsTrackerState {
  return {
    smoothedWorkMs: 0,
    hasWorkSample: false,
    workSamples: new Float32Array(FPS_ONE_PERCENT_WINDOW),
    workSampleIndex: 0,
    workSampleCount: 0,
    displayFrames: 0,
    lastReportMs: nowMs,
    smoothedDisplayFps: 0,
    hasDisplaySample: false,
    lastDrawCalls: 0,
  };
}

export function resetFpsTrackerState(state: FpsTrackerState, nowMs = 0): void {
  state.smoothedWorkMs = 0;
  state.hasWorkSample = false;
  state.workSamples.fill(0);
  state.workSampleIndex = 0;
  state.workSampleCount = 0;
  state.displayFrames = 0;
  state.lastReportMs = nowMs;
  state.smoothedDisplayFps = 0;
  state.hasDisplaySample = false;
  state.lastDrawCalls = 0;
}

export function recordRenderedFrameMetrics(
  state: FpsTrackerState,
  rawWorkMs: number,
  drawCalls: number
): void {
  const workMs = Math.max(0.1, Number.isFinite(rawWorkMs) ? rawWorkMs : 0.1);
  if (!state.hasWorkSample) {
    state.smoothedWorkMs = workMs;
    state.hasWorkSample = true;
  } else {
    state.smoothedWorkMs =
      state.smoothedWorkMs * (1 - FPS_WORK_EMA_ALPHA) + workMs * FPS_WORK_EMA_ALPHA;
  }

  state.workSamples[state.workSampleIndex] = workMs;
  state.workSampleIndex = (state.workSampleIndex + 1) % FPS_ONE_PERCENT_WINDOW;
  if (state.workSampleCount < FPS_ONE_PERCENT_WINDOW) {
    state.workSampleCount++;
  }
  state.lastDrawCalls = Math.max(0, Math.round(drawCalls));
}

export function computeOnePercentLowFps(state: FpsTrackerState): number {
  if (state.workSampleCount <= 0) return 0;
  let worstWorkMs = 0.1;
  for (let i = 0; i < state.workSampleCount; i++) {
    const sample = state.workSamples[i];
    if (sample > worstWorkMs) {
      worstWorkMs = sample;
    }
  }
  return Math.max(1, Math.round(1000 / worstWorkMs));
}

export function stepFpsReportWindow(
  state: FpsTrackerState,
  nowMs: number,
  reportIntervalMs = 250
): FpsStatsSnapshot | null {
  state.displayFrames++;
  const elapsedMs = nowMs - state.lastReportMs;
  if (elapsedMs < reportIntervalMs) {
    return null;
  }

  const instantDisplayFps = Math.max(0, (state.displayFrames * 1000) / Math.max(1, elapsedMs));
  if (!state.hasDisplaySample) {
    state.smoothedDisplayFps = instantDisplayFps;
    state.hasDisplaySample = true;
  } else {
    state.smoothedDisplayFps = state.smoothedDisplayFps * 0.55 + instantDisplayFps * 0.45;
  }

  const displayFps = Math.max(0, Math.round(state.smoothedDisplayFps));
  const workMs = state.hasWorkSample ? Math.max(0.1, state.smoothedWorkMs) : Math.max(0.1, 1000 / Math.max(1, displayFps));
  const trueFps = Math.max(1, Math.round(1000 / workMs));
  const onePercentLowFps = state.workSampleCount > 0 ? computeOnePercentLowFps(state) : displayFps;
  const isVSyncCapped = displayFps >= 20 && trueFps > Math.round(displayFps * 1.15);

  state.displayFrames = 0;
  state.lastReportMs = nowMs;

  return {
    trueFps,
    displayFps,
    workMs,
    onePercentLowFps,
    drawCalls: state.lastDrawCalls,
    isVSyncCapped,
  };
}

export function formatPrimaryFpsLabel(stats: Pick<FpsStatsSnapshot, 'trueFps' | 'displayFps' | 'isVSyncCapped'>): string {
  if (stats.isVSyncCapped) {
    return `${stats.trueFps} FPS (${stats.displayFps}Hz VSync)`;
  }
  return `${stats.trueFps} FPS`;
}
