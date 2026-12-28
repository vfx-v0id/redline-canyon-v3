import {
  ALL_AUDIO_ZONES,
  ENGINE_PRESETS,
  computeAirborneRevState,
  computeEngineFrequency,
  computeFlagFlutter,
  computeOrganicEngineMod,
  computeProximityAudio,
  computeStormSurfaceState,
  computeThrottleFilterFreq,
  computeWindWhistleState,
  isHeavyVehicle,
  makeAsymmetricSoftClipCurve,
  makeSoftClipCurve,
  normalizeAudioVehicleType,
  resolveAudioWeather,
  zoneToGuardrailMaterial,
  zoneToSurface,
  type AudioVehicleType,
  type AudioWeatherMode,
  type AudioZone,
  type EnginePreset,
  type GuardrailMaterial,
} from './audioProfile';
import {
  cleanTrackTitle,
  detectRcutFolderLabel,
  filesToRadioTracks,
  formatStandbyClock,
  getDjProfile,
  pickChatterSegment,
  probeAndPreloadRadioChatter,
  revokeRadioTrackUrls,
  scanPlatformRcutTracks,
  type DjStyle,
  type RadioPhase,
  type RadioStateSnapshot,
  type RadioTrack,
} from './radioBridge';

export type { AudioVehicleType, AudioZone, GuardrailMaterial };

export interface EngineAudioFrame {
  speedRatio: number;
  speedMps: number;
  throttle: number; // 0..1
  isBraking: boolean;
  isBoosting: boolean;
  isAirborne: boolean;
  isHandbraking: boolean;
  slipRatio: number; // 0..1 lateral slide intensity
  stuntMode: 'none' | 'burnout' | 'rev';
  revNormalized: number;
  blizzardBlend: number;
  angularRollSpeed: number; // rad/s during barrel roll / spin
  inWater?: boolean;
  waterDepth?: number;
  zone: AudioZone;
  vehicleType: AudioVehicleType;
}

export interface RivalAudioSample {
  id: string;
  vehicleType: AudioVehicleType;
  speedRatio: number;
  isBoosting: boolean;
  relRightX: number;
  distance: number;
  closingSpeed: number;
}

export interface TitleCutsceneJumperAudio {
  id: string;
  vehicleType: AudioVehicleType;
  speedRatio: number;
  isBoosting: boolean;
  isAirborne: boolean;
  relRightX: number;
  distance: number;
  closingSpeed: number;
}

export interface TitleCutsceneAudioFrame {
  heroVehicleType: AudioVehicleType;
  heroRelRightX: number;
  heroDistance: number;
  isHeroShot: boolean;
  isRearFlagShot: boolean;
  loopFade: number; // 0 clear .. 1 black dip
  jumpers: [TitleCutsceneJumperAudio, TitleCutsceneJumperAudio];
}

interface VoiceDriveParams {
  now: number;
  f0: number;
  speedRatio: number;
  throttle: number;
  isBoosting: boolean;
  isAirborne: boolean;
  isBrakingOrCoasting: boolean;
  filterHz: number;
  gain: number;
  freqTc: number;
  volTc: number;
  pan?: number;
}

interface EngineVoice {
  presetId: AudioVehicleType;
  outGain: GainNode;
  panner: StereoPannerNode | null;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
  assignedId: string | null;
  drive: (p: VoiceDriveParams) => void;
}

const MAX_RIVAL_VOICES = 4;
const ZONE_XFADE_TC = 0.15;
const WEATHER_XFADE_TC = 0.25;
const MASTER_VOLUME = 0.5;

export class CanyonAudio {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;

  // Seamless looping procedural noise buffers
  private pinkBrownBuffer: AudioBuffer | null = null;
  private sandGravelBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;

  // WaveShaper distortion curve cache per vehicle preset
  private shaperCurves: Partial<Record<AudioVehicleType, Float32Array<ArrayBuffer>>> = {};

  // Player & pooled rival distinct-topology engine voices
  private playerVoice: EngineVoice | null = null;
  private rivalVoices: EngineVoice[] = [];
  // Dedicated title cutscene voices (hero idle + 2 ramp jumpers)
  private cutsceneHeroVoice: EngineVoice | null = null;
  private cutsceneJumperVoices: EngineVoice[] = [];
  private cutsceneActive = false;
  private activeVehicleType: AudioVehicleType = 'buggy';
  private activeZone: AudioZone = 'desert_canyon';

  // Strictly isolated ambient beds (one GainNode per zone)
  private ambientGains: Record<AudioZone, GainNode | null> = {
    desert_canyon: null,
    dragon_valley: null,
    desert_village: null,
    mountain_pass: null,
  };
  private canyonWindFilter: BiquadFilterNode | null = null;
  private villageWindFilter: BiquadFilterNode | null = null;
  private dragonRumbleFilter: BiquadFilterNode | null = null;
  private dragonAshFilter: BiquadFilterNode | null = null;
  private dragonRumbleOsc: OscillatorNode | null = null;
  private mountainWindFilter: BiquadFilterNode | null = null;

  // Strictly isolated Weather & Aeolian Wind-Whistle root channels
  private clearWindGain: GainNode | null = null;
  private clearAirFilter: BiquadFilterNode | null = null;
  private clearAirGain: GainNode | null = null;
  private clearWhistleFilter: BiquadFilterNode | null = null;
  private clearWhistleGain: GainNode | null = null;
  private clearWhistleOsc: OscillatorNode | null = null;
  private clearHarmonicFilter: BiquadFilterNode | null = null;
  private clearHarmonicGain: GainNode | null = null;

  private sandstormGain: GainNode | null = null;
  private sandGaleFilter: BiquadFilterNode | null = null;
  private sandGaleGain: GainNode | null = null;
  private sandWhistleFilter: BiquadFilterNode | null = null;
  private sandWhistleGain: GainNode | null = null;
  private sandWhistleOsc: OscillatorNode | null = null;
  private sandHarmonicFilter: BiquadFilterNode | null = null;
  private sandHarmonicGain: GainNode | null = null;
  private sandGritFilter: BiquadFilterNode | null = null;
  private sandGritGain: GainNode | null = null;

  private snowstormGain: GainNode | null = null;
  private snowGaleFilter: BiquadFilterNode | null = null;
  private snowGaleGain: GainNode | null = null;
  private snowWhistleFilter: BiquadFilterNode | null = null;
  private snowWhistleGain: GainNode | null = null;
  private snowWhistleOsc: OscillatorNode | null = null;
  private snowHarmonicFilter: BiquadFilterNode | null = null;
  private snowHarmonicGain: GainNode | null = null;
  private snowSleetFilter: BiquadFilterNode | null = null;
  private snowSleetGain: GainNode | null = null;

  // Strictly isolated tire surface beds (clear vs storm surfaces)
  private sandTireGain: GainNode | null = null;
  private sandTireFilter: BiquadFilterNode | null = null;
  private sandPopGain: GainNode | null = null;
  private sandPopFilter: BiquadFilterNode | null = null;
  private sandDragGain: GainNode | null = null;
  private sandDragFilter: BiquadFilterNode | null = null;
  private hardHumGain: GainNode | null = null;
  private hardHumFilter: BiquadFilterNode | null = null;
  private hardHissGain: GainNode | null = null;
  private hardHissFilter: BiquadFilterNode | null = null;
  private snowCrunchGain: GainNode | null = null;
  private snowCrunchFilter: BiquadFilterNode | null = null;
  private iceSkidGain: GainNode | null = null;
  private iceSkidFilter: BiquadFilterNode | null = null;

  // Mode-locked guardrail scrape loops
  private woodScrapeGain: GainNode | null = null;
  private woodScrapeFilter: BiquadFilterNode | null = null;
  private woodScrapeLfo: OscillatorNode | null = null;
  private steelScrapeGain: GainNode | null = null;
  private steelScrapeFilter: BiquadFilterNode | null = null;

  // Vehicle-to-vehicle side scrape loop
  private vehicleScrapeGain: GainNode | null = null;
  private vehicleScrapeFilter: BiquadFilterNode | null = null;

  // Action & stunt loops
  private burnoutSandGain: GainNode | null = null;
  private burnoutSandFilter: BiquadFilterNode | null = null;
  private burnoutRoadGain: GainNode | null = null;
  private burnoutRoadFilter: BiquadFilterNode | null = null;
  private burnoutWhineOsc: OscillatorNode | null = null;
  private burnoutWhineGain: GainNode | null = null;

  private driftSandGain: GainNode | null = null;
  private driftSandFilter: BiquadFilterNode | null = null;
  private driftRoadGain: GainNode | null = null;
  private driftRoadOscA: OscillatorNode | null = null;
  private driftRoadOscB: OscillatorNode | null = null;
  private driftRoadLfo: OscillatorNode | null = null;

  private nitroJetGain: GainNode | null = null;
  private nitroJetFilter: BiquadFilterNode | null = null;
  private nitroWhistleOsc: OscillatorNode | null = null;
  private nitroWhistleGain: GainNode | null = null;
  private nitroSubOsc: OscillatorNode | null = null;
  private nitroSubGain: GainNode | null = null;

  private airRushGain: GainNode | null = null;
  private airRushFilter: BiquadFilterNode | null = null;

  // Player-only subtle rear flag cloth flutter
  private flagGain: GainNode | null = null;
  private flagFilter: BiquadFilterNode | null = null;

  // Continuous shallow-water wading wake loop (bandpass 600–3200 Hz + wave-slap modulation)
  private waterWakeGain: GainNode | null = null;
  private waterWakeFilter: BiquadFilterNode | null = null;

  // Title cutscene wind & jumper air swoosh
  private cutsceneWindGain: GainNode | null = null;
  private cutsceneWindFilter: BiquadFilterNode | null = null;
  private cutsceneSwooshGain: GainNode | null = null;
  private cutsceneSwooshFilter: BiquadFilterNode | null = null;
  private cutsceneSwooshPan: StereoPannerNode | null = null;
  private cutsceneFlagGain: GainNode | null = null;
  private cutsceneFlagFilter: BiquadFilterNode | null = null;

  // Track active looping buffer sources / oscillators for clean dispose
  private loopingSources: Array<AudioScheduledSourceNode> = [];

  private muted = false;
  private active = false;
  private prevBoosting = false;
  private prevAirborne = false;
  private airRevBlend = 0;
  private landTorqueDipTimer = 0;
  private prevThrottle = 0;
  private decelPopCooldown = 0;
  private lastUpdateTime = 0;
  private lastNitroIgniteMs = 0;
  private lastBovMs = 0;
  private lastUiClickMs = 0;
  private lastUiHoverMs = 0;
  private lastZone: AudioZone = 'desert_canyon';
  private lastWeather: AudioWeatherMode = 'clear';
  private weatherClearSettleTimer = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : MASTER_VOLUME, this.ctx.currentTime, 0.04);
    }
    rcutRadio.setMasterMuted(muted);
  }

  public setPlayerVehicle(vehicleType: AudioVehicleType): void {
    const next = normalizeAudioVehicleType(vehicleType);
    if (next === this.activeVehicleType) return;
    this.activeVehicleType = next;
    if (this.ctx && this.compressor) {
      if (this.playerVoice) {
        this.disposeVoice(this.playerVoice);
      }
      this.playerVoice = this.createEngineVoice(this.ctx, next, false, this.compressor);
      if (this.cutsceneHeroVoice) {
        this.disposeVoice(this.cutsceneHeroVoice);
        this.cutsceneHeroVoice = this.createEngineVoice(this.ctx, next, true, this.compressor);
      }
    }
  }

  public setZone(zone: AudioZone): void {
    const prevZone = this.activeZone;
    this.activeZone = zone;
    this.lastZone = zone;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (prevZone !== zone) {
      for (const z of ALL_AUDIO_ZONES) {
        if (z !== zone) {
          this.hardZeroGain(this.ambientGains[z], now);
        }
      }
      this.applyWeatherIsolation(zone, this.lastWeather, now, true);
    }
    if (this.active) {
      this.applyZoneIsolation(zone, now);
    }
  }

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // Master DynamicsCompressor limiter -> master GainNode (0.5) -> destination
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : MASTER_VOLUME;

    compressor.connect(master);
    master.connect(ctx.destination);
    this.compressor = compressor;
    this.masterGain = master;

    // Precompute soft-clipping exhaust WaveShaper curves (asymmetric open-pipe for Buggy!)
    (Object.keys(ENGINE_PRESETS) as AudioVehicleType[]).forEach((key) => {
      this.shaperCurves[key] = (
        key === 'buggy'
          ? makeAsymmetricSoftClipCurve(ENGINE_PRESETS[key].drive + 0.65, 0.28, 512)
          : makeSoftClipCurve(ENGINE_PRESETS[key].drive, 512)
      ) as unknown as Float32Array<ArrayBuffer>;
    });

    // Generate seamless crossfaded looping noise buffers
    this.pinkBrownBuffer = this.createSeamlessNoiseBuffer(ctx, 3.0, 'pinkBrown');
    this.sandGravelBuffer = this.createSeamlessNoiseBuffer(ctx, 3.0, 'sandGravel');
    this.whiteNoiseBuffer = this.createSeamlessNoiseBuffer(ctx, 1.6, 'white');

    // Player engine voice using vehicle-specific synthesis topology
    this.playerVoice = this.createEngineVoice(ctx, this.activeVehicleType, false, compressor);

    // Pooled rival proximity voices with stereo panning (lazily swapped to rival's exact topology)
    this.rivalVoices = [];
    for (let i = 0; i < MAX_RIVAL_VOICES; i++) {
      this.rivalVoices.push(this.createEngineVoice(ctx, 'buggy', true, compressor));
    }

    // Dedicated title cutscene voices (hero idle + 2 jumpers)
    this.cutsceneHeroVoice = this.createEngineVoice(ctx, this.activeVehicleType, true, compressor);
    this.cutsceneJumperVoices = [
      this.createEngineVoice(ctx, 'trophy-truck', true, compressor),
      this.createEngineVoice(ctx, 'buggy', true, compressor),
    ];

    // Dedicated isolated ambient beds (one GainNode per zone)
    this.initAmbientBeds(ctx, compressor);

    // Dedicated isolated Weather & Aeolian wind-whistle / storm channels
    this.initWeatherWindBeds(ctx, compressor);

    // Dedicated isolated surface tire beds (sand vs hard_road + storm snow/ice/sand-drag)
    this.initSurfaceBeds(ctx, compressor);

    // Mode-locked guardrail scrape loops (wood vs steel)
    this.initGuardrailScrapes(ctx, compressor);

    // Vehicle-to-vehicle scrape loop
    this.initVehicleScrape(ctx, compressor);

    // Action & stunt loops (burnout, drift, nitro jet, airborne barrel-roll wind)
    this.initStuntLoops(ctx, compressor);

    this.silenceAllLoopsImmediate();
  }

  private createSeamlessNoiseBuffer(
    ctx: AudioContext,
    durationSec: number,
    kind: 'pinkBrown' | 'sandGravel' | 'white'
  ): AudioBuffer {
    const len = Math.max(1024, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    if (kind === 'white') {
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (kind === 'pinkBrown') {
      // Hybrid pink/brown noise for silky wind, road hiss, rumble & nitro jet
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let brown = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.029;
        b1 = 0.985 * b1 + w * 0.032;
        b2 = 0.950 * b2 + w * 0.048;
        brown = (brown + 0.025 * w) / 1.025;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2) * 1.45 + brown * 1.9 + w * 0.08));
      }
    } else {
      // Granular sand/gravel texture: brown base + rapid sparse pebble/sand pops
      let brown = 0;
      let pop = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        brown = (brown + 0.055 * w) / 1.055;
        if (Math.random() < 0.0085) {
          pop = (Math.random() * 2 - 1) * (0.45 + Math.random() * 0.55);
        } else {
          pop *= 0.88;
        }
        data[i] = Math.max(-1, Math.min(1, brown * 2.1 + w * 0.16 + pop * 0.72));
      }
    }

    // Short loop-boundary crossfade (150ms) so looping has zero seam click
    const fadeSamples = Math.min(Math.floor(len * 0.1), Math.floor(ctx.sampleRate * 0.15));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = len - fadeSamples + i;
      data[i] = data[i] * t + data[tailIdx] * (1 - t);
    }

    return buffer;
  }

  private trackSource<T extends AudioScheduledSourceNode>(src: T): T {
    this.loopingSources.push(src);
    return src;
  }

  private createLoopSource(ctx: AudioContext, buffer: AudioBuffer, offset = 0): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const safeOffset = buffer.duration > 0.2 ? offset % (buffer.duration * 0.9) : 0;
    src.start(0, safeOffset);
    return this.trackSource(src);
  }

  private disposeVoice(voice: EngineVoice): void {
    for (const s of voice.sources) {
      try {
        s.stop();
        s.disconnect();
      } catch {
        // ignore stop errors on already stopped source
      }
    }
    for (const n of voice.nodes) {
      try {
        n.disconnect();
      } catch {
        // ignore disconnect errors
      }
    }
    try {
      voice.outGain.disconnect();
      voice.panner?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    voice.sources = [];
    voice.nodes = [];
  }

  private ensureVoiceTopology(
    voice: EngineVoice,
    vehicleType: AudioVehicleType,
    withPanner: boolean,
    dest: AudioNode
  ): EngineVoice {
    if (voice.presetId === vehicleType || !this.ctx) return voice;
    const assigned = voice.assignedId;
    this.disposeVoice(voice);
    const next = this.createEngineVoice(this.ctx, vehicleType, withPanner, dest);
    next.assignedId = assigned;
    return next;
  }

  /**
   * Constructs one of 4 structurally distinct WebAudio engine topologies:
   * - desert-bike: 1-cylinder 4-stroke thumper (half-rate AM + pipe bandpass 180-520 Hz + chain/valve clatter)
   * - buggy: flat-4 / twin open-pipe (detuned saws + asymmetric pulse + asymmetric soft-clip + intake bark 320-900 Hz)
   * - trophy-truck: cross-plane race V8 (4 unevenly spaced harmonics + sub-bass 40-110 Hz + header snarl 600-2200 Hz)
   * - expedition-van: heavy turbo-diesel (dominant sub rumble 28-85 Hz + injector clatter 900-1600 Hz + turbo whistle 1800-4200 Hz)
   */
  private createEngineVoice(
    ctx: AudioContext,
    vehicleType: AudioVehicleType,
    withPanner: boolean,
    dest: AudioNode
  ): EngineVoice {
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    let panner: StereoPannerNode | null = null;
    if (withPanner && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.value = 0;
      outGain.connect(panner);
      panner.connect(dest);
    } else {
      outGain.connect(dest);
    }

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const regSrc = <T extends AudioScheduledSourceNode>(s: T): T => {
      sources.push(s);
      return s;
    };
    const regNode = <T extends AudioNode>(n: T): T => {
      nodes.push(n);
      return n;
    };

    const connectVoiceBase = (src: AudioNode) => src.connect(outGain);

    if (vehicleType === 'desert-bike') {
      // --- TOPOLOGY 1: 1-Cylinder 4-Stroke Dirt Bike Thumper ---
      const subOsc = regSrc(ctx.createOscillator());
      subOsc.type = 'sine';
      const fundOsc = regSrc(ctx.createOscillator());
      fundOsc.type = 'sawtooth';
      const upperOsc = regSrc(ctx.createOscillator());
      upperOsc.type = 'square';
      upperOsc.detune.value = 11;

      const subG = regNode(ctx.createGain());
      subG.gain.value = 0.62;
      const fundG = regNode(ctx.createGain());
      fundG.gain.value = 0.58;
      const upperG = regNode(ctx.createGain());
      upperG.gain.value = 0.2;

      const preAmp = regNode(ctx.createGain());
      preAmp.gain.value = 0.85;

      // Heavy half-rate 4-stroke thump modulation ("thump-thump-thump")
      const thumpLfo = regSrc(ctx.createOscillator());
      thumpLfo.type = 'sine';
      thumpLfo.frequency.value = 7;
      const thumpDepth = regNode(ctx.createGain());
      thumpDepth.gain.value = 0.54;
      thumpLfo.connect(thumpDepth);
      thumpDepth.connect(preAmp.gain);

      const shaper = regNode(ctx.createWaveShaper());
      shaper.oversample = '2x';
      shaper.curve = this.shaperCurves['desert-bike'] ?? null;

      // Parallel narrow resonant exhaust pipe bandpass (180-520 Hz) + throttle lowpass body
      const pipeBp = regNode(ctx.createBiquadFilter());
      pipeBp.type = 'bandpass';
      pipeBp.frequency.value = 260;
      pipeBp.Q.value = 3.6;
      const pipeG = regNode(ctx.createGain());
      pipeG.gain.value = 0.9;

      const bodyLp = regNode(ctx.createBiquadFilter());
      bodyLp.type = 'lowpass';
      bodyLp.frequency.value = 600;
      bodyLp.Q.value = 2.2;
      const bodyG = regNode(ctx.createGain());
      bodyG.gain.value = 0.55;

      subOsc.connect(subG);
      fundOsc.connect(fundG);
      upperOsc.connect(upperG);
      subG.connect(preAmp);
      fundG.connect(preAmp);
      upperG.connect(preAmp);
      preAmp.connect(shaper);
      shaper.connect(pipeBp);
      pipeBp.connect(pipeG);
      pipeG.connect(outGain);
      shaper.connect(bodyLp);
      bodyLp.connect(bodyG);
      bodyG.connect(outGain);

      // Mechanical chain / valve clatter noise (2600-4800 Hz)
      let clatterG: GainNode | null = null;
      let clatterBp: BiquadFilterNode | null = null;
      let clatterLfo: OscillatorNode | null = null;
      if (this.whiteNoiseBuffer) {
        const cn = regSrc(ctx.createBufferSource());
        cn.buffer = this.whiteNoiseBuffer;
        cn.loop = true;
        clatterBp = regNode(ctx.createBiquadFilter());
        clatterBp.type = 'bandpass';
        clatterBp.frequency.value = 3400;
        clatterBp.Q.value = 2.4;
        const clatterAmp = regNode(ctx.createGain());
        clatterAmp.gain.value = 0.5;
        clatterLfo = regSrc(ctx.createOscillator());
        clatterLfo.type = 'square';
        clatterLfo.frequency.value = 18;
        const clatterMod = regNode(ctx.createGain());
        clatterMod.gain.value = 0.45;
        clatterLfo.connect(clatterMod);
        clatterMod.connect(clatterAmp.gain);
        clatterG = regNode(ctx.createGain());
        clatterG.gain.value = 0.04;
        cn.connect(clatterBp);
        clatterBp.connect(clatterAmp);
        clatterAmp.connect(clatterG);
        connectVoiceBase(clatterG);
        cn.start(0, Math.random() * 0.8);
        clatterLfo.start();
      }

      subOsc.start();
      fundOsc.start();
      upperOsc.start();
      thumpLfo.start();

      return {
        presetId: 'desert-bike',
        outGain,
        panner,
        sources,
        nodes,
        assignedId: null,
        drive: (p) => {
          const s = Math.max(0, Math.min(1.3, p.speedRatio));
          subOsc.frequency.setTargetAtTime(p.f0 * 0.5, p.now, p.freqTc);
          fundOsc.frequency.setTargetAtTime(p.f0, p.now, p.freqTc);
          upperOsc.frequency.setTargetAtTime(p.f0 * 1.502, p.now, p.freqTc);
          thumpLfo.frequency.setTargetAtTime(6.5 + s * 16.5, p.now, 0.04);
          pipeBp.frequency.setTargetAtTime(Math.max(180, Math.min(520, 185 + s * 290 + p.throttle * 45)), p.now, 0.045);
          bodyLp.frequency.setTargetAtTime(p.filterHz, p.now, 0.045);
          if (clatterBp && clatterG && clatterLfo) {
            clatterBp.frequency.setTargetAtTime(2700 + s * 1950, p.now, 0.05);
            clatterLfo.frequency.setTargetAtTime(12 + s * 32, p.now, 0.05);
            clatterG.gain.setTargetAtTime(0.032 + s * 0.055 + (p.isBoosting ? 0.03 : 0), p.now, 0.05);
          }
          if (p.pan !== undefined && panner) panner.pan.setTargetAtTime(p.pan, p.now, 0.05);
          outGain.gain.setTargetAtTime(p.gain, p.now, p.volTc);
        },
      };
    }

    if (vehicleType === 'buggy') {
      // --- TOPOLOGY 2: Twin / Flat-4 Open-Pipe Dune Buggy ---
      const sawA = regSrc(ctx.createOscillator());
      sawA.type = 'sawtooth';
      const sawB = regSrc(ctx.createOscillator());
      sawB.type = 'sawtooth';
      sawB.detune.value = 13;
      const pulseOsc = regSrc(ctx.createOscillator());
      pulseOsc.type = 'square';
      pulseOsc.detune.value = -9;

      const gA = regNode(ctx.createGain());
      gA.gain.value = 0.52;
      const gB = regNode(ctx.createGain());
      gB.gain.value = 0.44;
      const gP = regNode(ctx.createGain());
      gP.gain.value = 0.28;

      const preAmp = regNode(ctx.createGain());
      preAmp.gain.value = 0.9;
      const raspLfo = regSrc(ctx.createOscillator());
      raspLfo.type = 'sawtooth';
      raspLfo.frequency.value = 14;
      const raspDepth = regNode(ctx.createGain());
      raspDepth.gain.value = 0.28;
      raspLfo.connect(raspDepth);
      raspDepth.connect(preAmp.gain);

      // Aggressive asymmetric soft-clipping for raw open-pipe even harmonics
      const shaper = regNode(ctx.createWaveShaper());
      shaper.oversample = '2x';
      shaper.curve = this.shaperCurves['buggy'] ?? null;

      // Mid-range intake bark bandpass (320-900 Hz) + main throttle lowpass
      const barkBp = regNode(ctx.createBiquadFilter());
      barkBp.type = 'bandpass';
      barkBp.frequency.value = 480;
      barkBp.Q.value = 2.4;
      const barkG = regNode(ctx.createGain());
      barkG.gain.value = 0.55;

      const bodyLp = regNode(ctx.createBiquadFilter());
      bodyLp.type = 'lowpass';
      bodyLp.frequency.value = 720;
      bodyLp.Q.value = 2.2;
      const bodyG = regNode(ctx.createGain());
      bodyG.gain.value = 0.72;

      sawA.connect(gA);
      sawB.connect(gB);
      pulseOsc.connect(gP);
      gA.connect(preAmp);
      gB.connect(preAmp);
      gP.connect(preAmp);
      preAmp.connect(shaper);
      shaper.connect(barkBp);
      barkBp.connect(barkG);
      barkG.connect(outGain);
      shaper.connect(bodyLp);
      bodyLp.connect(bodyG);
      bodyG.connect(outGain);

      sawA.start();
      sawB.start();
      pulseOsc.start();
      raspLfo.start();

      return {
        presetId: 'buggy',
        outGain,
        panner,
        sources,
        nodes,
        assignedId: null,
        drive: (p) => {
          const s = Math.max(0, Math.min(1.3, p.speedRatio));
          sawA.frequency.setTargetAtTime(p.f0, p.now, p.freqTc);
          sawB.frequency.setTargetAtTime(p.f0 * 0.503, p.now, p.freqTc);
          pulseOsc.frequency.setTargetAtTime(p.f0 * 1.496, p.now, p.freqTc);
          raspLfo.frequency.setTargetAtTime(11 + s * 28, p.now, 0.045);
          barkBp.frequency.setTargetAtTime(Math.max(320, Math.min(900, 320 + s * 420 + p.throttle * 160)), p.now, 0.045);
          barkG.gain.setTargetAtTime(0.38 + p.throttle * 0.36 + (p.isBoosting ? 0.16 : 0), p.now, 0.05);
          bodyLp.frequency.setTargetAtTime(p.filterHz, p.now, 0.045);
          if (p.pan !== undefined && panner) panner.pan.setTargetAtTime(p.pan, p.now, 0.05);
          outGain.gain.setTargetAtTime(p.gain, p.now, p.volTc);
        },
      };
    }

    if (vehicleType === 'trophy-truck') {
      // --- TOPOLOGY 3: High-Displacement Cross-Plane Race V8 ---
      // 4 unevenly spaced firing-order harmonics (strong 2nd & 4th order growl)
      const h1 = regSrc(ctx.createOscillator());
      h1.type = 'sawtooth';
      const h2 = regSrc(ctx.createOscillator());
      h2.type = 'sawtooth';
      h2.detune.value = -8;
      const h3 = regSrc(ctx.createOscillator());
      h3.type = 'triangle';
      h3.detune.value = 14;
      const h4 = regSrc(ctx.createOscillator());
      h4.type = 'sawtooth';
      h4.detune.value = -5;

      const g1 = regNode(ctx.createGain());
      g1.gain.value = 0.42;
      const g2 = regNode(ctx.createGain());
      g2.gain.value = 0.56; // strong 2nd order
      const g3 = regNode(ctx.createGain());
      g3.gain.value = 0.24;
      const g4 = regNode(ctx.createGain());
      g4.gain.value = 0.38; // strong 4th order

      const preAmp = regNode(ctx.createGain());
      preAmp.gain.value = 0.9;
      const v8Lfo = regSrc(ctx.createOscillator());
      v8Lfo.type = 'triangle';
      v8Lfo.frequency.value = 10;
      const v8Depth = regNode(ctx.createGain());
      v8Depth.gain.value = 0.34;
      v8Lfo.connect(v8Depth);
      v8Depth.connect(preAmp.gain);

      const shaper = regNode(ctx.createWaveShaper());
      shaper.oversample = '2x';
      shaper.curve = this.shaperCurves['trophy-truck'] ?? null;

      // Wide-open resonant header snarl (600-2200 Hz)
      const snarlBp = regNode(ctx.createBiquadFilter());
      snarlBp.type = 'bandpass';
      snarlBp.frequency.value = 950;
      snarlBp.Q.value = 1.9;
      const snarlG = regNode(ctx.createGain());
      snarlG.gain.value = 0.62;

      const bodyLp = regNode(ctx.createBiquadFilter());
      bodyLp.type = 'lowpass';
      bodyLp.frequency.value = 780;
      bodyLp.Q.value = 2.6;
      const bodyG = regNode(ctx.createGain());
      bodyG.gain.value = 0.72;

      // Dedicated chest-punching sub-bass (40-110 Hz)
      const subPunch = regSrc(ctx.createOscillator());
      subPunch.type = 'sine';
      const subPunchG = regNode(ctx.createGain());
      subPunchG.gain.value = 0.58;
      subPunch.connect(subPunchG);
      subPunchG.connect(outGain);

      h1.connect(g1);
      h2.connect(g2);
      h3.connect(g3);
      h4.connect(g4);
      g1.connect(preAmp);
      g2.connect(preAmp);
      g3.connect(preAmp);
      g4.connect(preAmp);
      preAmp.connect(shaper);
      shaper.connect(snarlBp);
      snarlBp.connect(snarlG);
      snarlG.connect(outGain);
      shaper.connect(bodyLp);
      bodyLp.connect(bodyG);
      bodyG.connect(outGain);

      h1.start();
      h2.start();
      h3.start();
      h4.start();
      v8Lfo.start();
      subPunch.start();

      return {
        presetId: 'trophy-truck',
        outGain,
        panner,
        sources,
        nodes,
        assignedId: null,
        drive: (p) => {
          const s = Math.max(0, Math.min(1.3, p.speedRatio));
          h1.frequency.setTargetAtTime(p.f0, p.now, p.freqTc);
          h2.frequency.setTargetAtTime(p.f0 * 1.988, p.now, p.freqTc);
          h3.frequency.setTargetAtTime(p.f0 * 2.965, p.now, p.freqTc);
          h4.frequency.setTargetAtTime(p.f0 * 3.972, p.now, p.freqTc);
          subPunch.frequency.setTargetAtTime(Math.max(40, Math.min(110, p.f0 * 0.62)), p.now, p.freqTc);
          v8Lfo.frequency.setTargetAtTime(9.5 + s * 25.5, p.now, 0.045);
          snarlBp.frequency.setTargetAtTime(Math.max(600, Math.min(2200, 620 + s * 1050 + p.throttle * 480)), p.now, 0.04);
          snarlG.gain.setTargetAtTime(0.32 + p.throttle * 0.42 + (p.isBoosting ? 0.2 : 0), p.now, 0.045);
          bodyLp.frequency.setTargetAtTime(p.filterHz, p.now, 0.045);
          if (p.pan !== undefined && panner) panner.pan.setTargetAtTime(p.pan, p.now, 0.05);
          outGain.gain.setTargetAtTime(p.gain, p.now, p.volTc);
        },
      };
    }

    // --- TOPOLOGY 4: Heavy Turbo-Diesel Expedition Van ---
    const subSine = regSrc(ctx.createOscillator());
    subSine.type = 'sine';
    const subTri = regSrc(ctx.createOscillator());
    subTri.type = 'triangle';
    subTri.detune.value = 5;
    const growlSaw = regSrc(ctx.createOscillator());
    growlSaw.type = 'sawtooth';

    const subSG = regNode(ctx.createGain());
    subSG.gain.value = 0.68;
    const subTG = regNode(ctx.createGain());
    subTG.gain.value = 0.52;
    const grG = regNode(ctx.createGain());
    grG.gain.value = 0.34;

    const preAmp = regNode(ctx.createGain());
    preAmp.gain.value = 0.88;
    const dieselLfo = regSrc(ctx.createOscillator());
    dieselLfo.type = 'triangle';
    dieselLfo.frequency.value = 8;
    const dieselDepth = regNode(ctx.createGain());
    dieselDepth.gain.value = 0.3;
    dieselLfo.connect(dieselDepth);
    dieselDepth.connect(preAmp.gain);

    const shaper = regNode(ctx.createWaveShaper());
    shaper.oversample = '2x';
    shaper.curve = this.shaperCurves['expedition-van'] ?? null;

    const bodyLp = regNode(ctx.createBiquadFilter());
    bodyLp.type = 'lowpass';
    bodyLp.frequency.value = 420;
    bodyLp.Q.value = 2.0;

    subSine.connect(subSG);
    subTri.connect(subTG);
    growlSaw.connect(grG);
    subSG.connect(preAmp);
    subTG.connect(preAmp);
    grG.connect(preAmp);
    preAmp.connect(shaper);
    shaper.connect(bodyLp);
    bodyLp.connect(outGain);

    // Characteristic mechanical diesel injector clatter (900-1600 Hz impulse-modulated noise)
    let clatterBp: BiquadFilterNode | null = null;
    let clatterOut: GainNode | null = null;
    let clatterLfo: OscillatorNode | null = null;
    if (this.whiteNoiseBuffer) {
      const dn = regSrc(ctx.createBufferSource());
      dn.buffer = this.whiteNoiseBuffer;
      dn.loop = true;
      clatterBp = regNode(ctx.createBiquadFilter());
      clatterBp.type = 'bandpass';
      clatterBp.frequency.value = 1220;
      clatterBp.Q.value = 2.8;
      const pulseAmp = regNode(ctx.createGain());
      pulseAmp.gain.value = 0.48;
      clatterLfo = regSrc(ctx.createOscillator());
      clatterLfo.type = 'sawtooth';
      clatterLfo.frequency.value = 11;
      const modG = regNode(ctx.createGain());
      modG.gain.value = 0.45;
      clatterLfo.connect(modG);
      modG.connect(pulseAmp.gain);
      clatterOut = regNode(ctx.createGain());
      clatterOut.gain.value = 0.08;
      dn.connect(clatterBp);
      clatterBp.connect(pulseAmp);
      pulseAmp.connect(clatterOut);
      clatterOut.connect(outGain);
      dn.start(0, Math.random() * 0.9);
      clatterLfo.start();
    }

    // Subtle continuous turbocharger whistle (high-Q sine rising 1800-4200 Hz with throttle load)
    const turboOsc = regSrc(ctx.createOscillator());
    turboOsc.type = 'sine';
    turboOsc.frequency.value = 1850;
    const turboGain = regNode(ctx.createGain());
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(outGain);

    subSine.start();
    subTri.start();
    growlSaw.start();
    dieselLfo.start();
    turboOsc.start();

    return {
      presetId: 'expedition-van',
      outGain,
      panner,
      sources,
      nodes,
      assignedId: null,
      drive: (p) => {
        const s = Math.max(0, Math.min(1.3, p.speedRatio));
        const subHz = Math.max(28, Math.min(85, p.f0 * 0.52));
        subSine.frequency.setTargetAtTime(subHz, p.now, p.freqTc);
        subTri.frequency.setTargetAtTime(subHz * 1.006, p.now, p.freqTc);
        growlSaw.frequency.setTargetAtTime(p.f0 * 1.02, p.now, p.freqTc);
        dieselLfo.frequency.setTargetAtTime(7.5 + s * 17.5, p.now, 0.05);
        bodyLp.frequency.setTargetAtTime(p.filterHz * 0.92, p.now, 0.05);
        if (clatterBp && clatterOut && clatterLfo) {
          clatterBp.frequency.setTargetAtTime(920 + s * 520 + p.throttle * 140, p.now, 0.05);
          clatterLfo.frequency.setTargetAtTime(8 + s * 18, p.now, 0.05);
          clatterOut.gain.setTargetAtTime(0.085 + p.throttle * 0.055, p.now, 0.05);
        }
        const turboLoad = Math.max(0, Math.min(1, s * 0.55 + p.throttle * 0.45 + (p.isBoosting ? 0.25 : 0)));
        turboOsc.frequency.setTargetAtTime(1800 + turboLoad * 2400, p.now, 0.08);
        turboGain.gain.setTargetAtTime(turboLoad > 0.14 ? 0.014 + turboLoad * 0.042 : 0.002, p.now, 0.08);
        if (p.pan !== undefined && panner) panner.pan.setTargetAtTime(p.pan, p.now, 0.05);
        outGain.gain.setTargetAtTime(p.gain, p.now, p.volTc);
      },
    };
  }

  private initAmbientBeds(ctx: AudioContext, dest: AudioNode): void {
    if (!this.pinkBrownBuffer) return;

    // 1. Desert Canyon: dry open canyon wind (220–550 Hz)
    const canyonSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.1);
    const canyonFilter = ctx.createBiquadFilter();
    canyonFilter.type = 'bandpass';
    canyonFilter.frequency.value = 340;
    canyonFilter.Q.value = 0.85;
    const canyonGain = ctx.createGain();
    canyonGain.gain.value = 0;
    canyonSrc.connect(canyonFilter);
    canyonFilter.connect(canyonGain);
    canyonGain.connect(dest);
    this.canyonWindFilter = canyonFilter;
    this.ambientGains.desert_canyon = canyonGain;

    // 2. Desert Village: dry open canyon wind (220–550 Hz, slightly softer/warmer)
    const villageSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.9);
    const villageFilter = ctx.createBiquadFilter();
    villageFilter.type = 'bandpass';
    villageFilter.frequency.value = 290;
    villageFilter.Q.value = 0.78;
    const villageGain = ctx.createGain();
    villageGain.gain.value = 0;
    villageSrc.connect(villageFilter);
    villageFilter.connect(villageGain);
    villageGain.connect(dest);
    this.villageWindFilter = villageFilter;
    this.ambientGains.desert_village = villageGain;

    // 3. Dragon Valley ONLY: subterranean volcanic rumble (50–90 Hz) + hot ash wind (300–700 Hz)
    const dragonGain = ctx.createGain();
    dragonGain.gain.value = 0;

    const rumbleSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 1.4);
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 78;
    rumbleFilter.Q.value = 2.0;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0.85;
    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(dragonGain);

    const rumbleOsc = this.trackSource(ctx.createOscillator());
    rumbleOsc.type = 'sine';
    rumbleOsc.frequency.value = 56;
    const rumbleOscGain = ctx.createGain();
    rumbleOscGain.gain.value = 0.28;
    rumbleOsc.connect(rumbleOscGain);
    rumbleOscGain.connect(dragonGain);
    rumbleOsc.start();
    this.dragonRumbleOsc = rumbleOsc;
    this.dragonRumbleFilter = rumbleFilter;

    const ashSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 2.1);
    const ashFilter = ctx.createBiquadFilter();
    ashFilter.type = 'bandpass';
    ashFilter.frequency.value = 460;
    ashFilter.Q.value = 1.05;
    const ashGain = ctx.createGain();
    ashGain.gain.value = 0.52;
    ashSrc.connect(ashFilter);
    ashFilter.connect(ashGain);
    ashGain.connect(dragonGain);
    this.dragonAshFilter = ashFilter;

    dragonGain.connect(dest);
    this.ambientGains.dragon_valley = dragonGain;

    // 4. Mountain Pass ONLY: crisp alpine wind (250–600 Hz)
    const mpSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.55);
    const mpFilter = ctx.createBiquadFilter();
    mpFilter.type = 'bandpass';
    mpFilter.frequency.value = 410;
    mpFilter.Q.value = 1.1;
    const mpGain = ctx.createGain();
    mpGain.gain.value = 0;
    mpSrc.connect(mpFilter);
    mpFilter.connect(mpGain);
    mpGain.connect(dest);
    this.mountainWindFilter = mpFilter;
    this.ambientGains.mountain_pass = mpGain;
  }

  private initWeatherWindBeds(ctx: AudioContext, dest: AudioNode): void {
    if (!this.pinkBrownBuffer || !this.whiteNoiseBuffer || !this.sandGravelBuffer) return;

    const buildWhistleLayer = (
      parent: AudioNode,
      pinkOffset: number,
      whiteOffset: number,
      initialHz: number,
      initialQ: number,
      harmonicCapHz: number
    ) => {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = initialHz;
      bp.Q.value = initialQ;

      const pinkSrc = this.createLoopSource(ctx, this.pinkBrownBuffer!, pinkOffset);
      const pinkMix = ctx.createGain();
      pinkMix.gain.value = 0.88;
      pinkSrc.connect(pinkMix);
      pinkMix.connect(bp);

      const whiteSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer!, whiteOffset);
      const whiteMix = ctx.createGain();
      whiteMix.gain.value = 0.24;
      whiteSrc.connect(whiteMix);
      whiteMix.connect(bp);

      const wGain = ctx.createGain();
      wGain.gain.value = 0;
      bp.connect(wGain);
      wGain.connect(parent);

      const osc = this.trackSource(ctx.createOscillator());
      osc.type = 'sine';
      osc.frequency.value = initialHz;
      const hLp = ctx.createBiquadFilter();
      hLp.type = 'lowpass';
      hLp.frequency.value = harmonicCapHz;
      hLp.Q.value = 0.7;
      const hGain = ctx.createGain();
      hGain.gain.value = 0;
      osc.connect(hLp);
      hLp.connect(hGain);
      hGain.connect(parent);
      osc.start();

      return { bp, wGain, osc, hLp, hGain };
    };

    // 1. Clear Weather High-Speed Passing Air + Subtle Aerodynamic Whistle (Q=9, 420-950 Hz)
    const clearRoot = ctx.createGain();
    clearRoot.gain.value = 0;
    clearRoot.connect(dest);
    this.clearWindGain = clearRoot;

    const clearAirSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.35);
    const clearAirBp = ctx.createBiquadFilter();
    clearAirBp.type = 'bandpass';
    clearAirBp.frequency.value = 260;
    clearAirBp.Q.value = 0.75;
    const clearAirG = ctx.createGain();
    clearAirG.gain.value = 0;
    clearAirSrc.connect(clearAirBp);
    clearAirBp.connect(clearAirG);
    clearAirG.connect(clearRoot);
    this.clearAirFilter = clearAirBp;
    this.clearAirGain = clearAirG;

    const clearW = buildWhistleLayer(clearRoot, 1.25, 0.45, 560, 9, 1150);
    this.clearWhistleFilter = clearW.bp;
    this.clearWhistleGain = clearW.wGain;
    this.clearWhistleOsc = clearW.osc;
    this.clearHarmonicFilter = clearW.hLp;
    this.clearHarmonicGain = clearW.hGain;

    // 2. Desert / Valley Sandstorm Channel: Heavy Gale (110-350 Hz) + Hollow Whistle (Q=10, 300-780 Hz) + Sand-Grit Hiss (2400-5800 Hz)
    const sandRoot = ctx.createGain();
    sandRoot.gain.value = 0;
    sandRoot.connect(dest);
    this.sandstormGain = sandRoot;

    const sandGaleSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 1.75);
    const sandGaleBp = ctx.createBiquadFilter();
    sandGaleBp.type = 'bandpass';
    sandGaleBp.frequency.value = 210;
    sandGaleBp.Q.value = 0.9;
    const sandGaleG = ctx.createGain();
    sandGaleG.gain.value = 0;
    sandGaleSrc.connect(sandGaleBp);
    sandGaleBp.connect(sandGaleG);
    sandGaleG.connect(sandRoot);
    this.sandGaleFilter = sandGaleBp;
    this.sandGaleGain = sandGaleG;

    const sandW = buildWhistleLayer(sandRoot, 0.65, 0.9, 480, 10, 980);
    this.sandWhistleFilter = sandW.bp;
    this.sandWhistleGain = sandW.wGain;
    this.sandWhistleOsc = sandW.osc;
    this.sandHarmonicFilter = sandW.hLp;
    this.sandHarmonicGain = sandW.hGain;

    const sandGritSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 0.85);
    const sandGritBp = ctx.createBiquadFilter();
    sandGritBp.type = 'bandpass';
    sandGritBp.frequency.value = 3800;
    sandGritBp.Q.value = 1.25;
    const sandGritG = ctx.createGain();
    sandGritG.gain.value = 0;
    sandGritSrc.connect(sandGritBp);
    sandGritBp.connect(sandGritG);
    sandGritG.connect(sandRoot);
    this.sandGritFilter = sandGritBp;
    this.sandGritGain = sandGritG;

    // 3. Mountain Pass Snowstorm / Blizzard Channel: Roaring Gale (95-280 Hz) + Sharp Whistle (Q=14, 550-1450 Hz) + Ice/Sleet Micro-Ticks
    const snowRoot = ctx.createGain();
    snowRoot.gain.value = 0;
    snowRoot.connect(dest);
    this.snowstormGain = snowRoot;

    const snowGaleSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 2.35);
    const snowGaleBp = ctx.createBiquadFilter();
    snowGaleBp.type = 'bandpass';
    snowGaleBp.frequency.value = 175;
    snowGaleBp.Q.value = 1.05;
    const snowGaleG = ctx.createGain();
    snowGaleG.gain.value = 0;
    snowGaleSrc.connect(snowGaleBp);
    snowGaleBp.connect(snowGaleG);
    snowGaleG.connect(snowRoot);
    this.snowGaleFilter = snowGaleBp;
    this.snowGaleGain = snowGaleG;

    const snowW = buildWhistleLayer(snowRoot, 2.05, 1.15, 880, 14, 1750);
    this.snowWhistleFilter = snowW.bp;
    this.snowWhistleGain = snowW.wGain;
    this.snowWhistleOsc = snowW.osc;
    this.snowHarmonicFilter = snowW.hLp;
    this.snowHarmonicGain = snowW.hGain;

    const snowSleetSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 2.25);
    const snowSleetBp = ctx.createBiquadFilter();
    snowSleetBp.type = 'bandpass';
    snowSleetBp.frequency.value = 4600;
    snowSleetBp.Q.value = 1.6;
    const snowSleetG = ctx.createGain();
    snowSleetG.gain.value = 0;
    snowSleetSrc.connect(snowSleetBp);
    snowSleetBp.connect(snowSleetG);
    snowSleetG.connect(snowRoot);
    this.snowSleetFilter = snowSleetBp;
    this.snowSleetGain = snowSleetG;
  }

  private initSurfaceBeds(ctx: AudioContext, dest: AudioNode): void {
    if (!this.sandGravelBuffer || !this.pinkBrownBuffer || !this.whiteNoiseBuffer) return;

    // Sand / Off-Road (desert_canyon & desert_village ONLY)
    const sandSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 0.2);
    const sandFilter = ctx.createBiquadFilter();
    sandFilter.type = 'bandpass';
    sandFilter.frequency.value = 280;
    sandFilter.Q.value = 0.9;
    const sandGain = ctx.createGain();
    sandGain.gain.value = 0;
    sandSrc.connect(sandFilter);
    sandFilter.connect(sandGain);
    sandGain.connect(dest);
    this.sandTireFilter = sandFilter;
    this.sandTireGain = sandGain;

    // Rapid granular sand/gravel crunch crackle layer
    const popSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 1.3);
    const popFilter = ctx.createBiquadFilter();
    popFilter.type = 'highpass';
    popFilter.frequency.value = 950;
    const popGain = ctx.createGain();
    popGain.gain.value = 0;
    popSrc.connect(popFilter);
    popFilter.connect(popGain);
    popGain.connect(dest);
    this.sandPopFilter = popFilter;
    this.sandPopGain = popGain;

    // Sandstorm heavy loose-sand tire drag (120-380 Hz)
    const dragSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 2.1);
    const dragFilter = ctx.createBiquadFilter();
    dragFilter.type = 'bandpass';
    dragFilter.frequency.value = 220;
    dragFilter.Q.value = 1.0;
    const dragGain = ctx.createGain();
    dragGain.gain.value = 0;
    dragSrc.connect(dragFilter);
    dragFilter.connect(dragGain);
    dragGain.connect(dest);
    this.sandDragFilter = dragFilter;
    this.sandDragGain = dragGain;

    // Hard Road / Black Stone / Asphalt (dragon_valley & mountain_pass ONLY)
    const humSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.75);
    const humFilter = ctx.createBiquadFilter();
    humFilter.type = 'bandpass';
    humFilter.frequency.value = 310;
    humFilter.Q.value = 1.2;
    const humGain = ctx.createGain();
    humGain.gain.value = 0;
    humSrc.connect(humFilter);
    humFilter.connect(humGain);
    humGain.connect(dest);
    this.hardHumFilter = humFilter;
    this.hardHumGain = humGain;

    const hissSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 1.85);
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 1650;
    hissFilter.Q.value = 1.05;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0;
    hissSrc.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(dest);
    this.hardHissFilter = hissFilter;
    this.hardHissGain = hissGain;

    // Mountain Pass Snowstorm Packed-Snow Tire Crunch (700-1800 Hz bandpass)
    const snowCrunchSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 0.65);
    const snowCrunchFilter = ctx.createBiquadFilter();
    snowCrunchFilter.type = 'bandpass';
    snowCrunchFilter.frequency.value = 1150;
    snowCrunchFilter.Q.value = 1.8;
    const snowCrunchGain = ctx.createGain();
    snowCrunchGain.gain.value = 0;
    snowCrunchSrc.connect(snowCrunchFilter);
    snowCrunchFilter.connect(snowCrunchGain);
    snowCrunchGain.connect(dest);
    this.snowCrunchFilter = snowCrunchFilter;
    this.snowCrunchGain = snowCrunchGain;

    // Mountain Pass Snowstorm Icy Tire Slip / Skid Hiss (1800-3600 Hz bandpass)
    const iceSkidSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.35);
    const iceSkidFilter = ctx.createBiquadFilter();
    iceSkidFilter.type = 'bandpass';
    iceSkidFilter.frequency.value = 2500;
    iceSkidFilter.Q.value = 2.0;
    const iceSkidGain = ctx.createGain();
    iceSkidGain.gain.value = 0;
    iceSkidSrc.connect(iceSkidFilter);
    iceSkidFilter.connect(iceSkidGain);
    iceSkidGain.connect(dest);
    this.iceSkidFilter = iceSkidFilter;
    this.iceSkidGain = iceSkidGain;
  }

  private initGuardrailScrapes(ctx: AudioContext, dest: AudioNode): void {
    if (!this.whiteNoiseBuffer) return;

    // Wood Guardrail Scrape (Endless Race ONLY): low-mid bandpass 250–650 Hz with rapid stutter
    const wSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.15);
    const wFilter = ctx.createBiquadFilter();
    wFilter.type = 'bandpass';
    wFilter.frequency.value = 420;
    wFilter.Q.value = 1.8;
    const wMod = ctx.createGain();
    wMod.gain.value = 0.7;
    const wLfo = this.trackSource(ctx.createOscillator());
    wLfo.type = 'square';
    wLfo.frequency.value = 26;
    const wLfoAmt = ctx.createGain();
    wLfoAmt.gain.value = 0.3;
    wLfo.connect(wLfoAmt);
    wLfoAmt.connect(wMod.gain);
    wLfo.start();
    const wGain = ctx.createGain();
    wGain.gain.value = 0;
    wSrc.connect(wFilter);
    wFilter.connect(wMod);
    wMod.connect(wGain);
    wGain.connect(dest);
    this.woodScrapeFilter = wFilter;
    this.woodScrapeGain = wGain;
    this.woodScrapeLfo = wLfo;

    // Steel Guardrail Scrape (Mountain Pass ONLY): high-Q bandpass sweeping 1400–3200 Hz
    const sSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.75);
    const sFilter = ctx.createBiquadFilter();
    sFilter.type = 'bandpass';
    sFilter.frequency.value = 2100;
    sFilter.Q.value = 4.2;
    const sGain = ctx.createGain();
    sGain.gain.value = 0;
    sSrc.connect(sFilter);
    sFilter.connect(sGain);
    sGain.connect(dest);
    this.steelScrapeFilter = sFilter;
    this.steelScrapeGain = sGain;
  }

  private initVehicleScrape(ctx: AudioContext, dest: AudioNode): void {
    if (!this.whiteNoiseBuffer) return;
    const src = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.42);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1850;
    filter.Q.value = 2.6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    this.vehicleScrapeFilter = filter;
    this.vehicleScrapeGain = gain;
  }

  private initStuntLoops(ctx: AudioContext, dest: AudioNode): void {
    if (!this.sandGravelBuffer || !this.pinkBrownBuffer || !this.whiteNoiseBuffer) return;

    // Burnout on SAND (heavy sand spray roar)
    const bsSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 0.6);
    const bsFilter = ctx.createBiquadFilter();
    bsFilter.type = 'bandpass';
    bsFilter.frequency.value = 520;
    bsFilter.Q.value = 0.75;
    const bsGain = ctx.createGain();
    bsGain.gain.value = 0;
    bsSrc.connect(bsFilter);
    bsFilter.connect(bsGain);
    bsGain.connect(dest);
    this.burnoutSandFilter = bsFilter;
    this.burnoutSandGain = bsGain;

    // Burnout on HARD ROAD (filtered noise + ~800 Hz rubber friction whine)
    const brSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.9);
    const brFilter = ctx.createBiquadFilter();
    brFilter.type = 'bandpass';
    brFilter.frequency.value = 1280;
    brFilter.Q.value = 1.9;
    const brGain = ctx.createGain();
    brGain.gain.value = 0;
    brSrc.connect(brFilter);
    brFilter.connect(brGain);
    brGain.connect(dest);
    this.burnoutRoadFilter = brFilter;
    this.burnoutRoadGain = brGain;

    const whineOsc = this.trackSource(ctx.createOscillator());
    whineOsc.type = 'sawtooth';
    whineOsc.frequency.value = 805;
    const whineFilter = ctx.createBiquadFilter();
    whineFilter.type = 'bandpass';
    whineFilter.frequency.value = 820;
    whineFilter.Q.value = 4.5;
    const whineGain = ctx.createGain();
    whineGain.gain.value = 0;
    whineOsc.connect(whineFilter);
    whineFilter.connect(whineGain);
    whineGain.connect(dest);
    whineOsc.start();
    this.burnoutWhineOsc = whineOsc;
    this.burnoutWhineGain = whineGain;

    // Handbrake / Drift on SAND (heavy gravel/sand slide hiss)
    const dsSrc = this.createLoopSource(ctx, this.sandGravelBuffer, 1.9);
    const dsFilter = ctx.createBiquadFilter();
    dsFilter.type = 'bandpass';
    dsFilter.frequency.value = 680;
    dsFilter.Q.value = 0.85;
    const dsGain = ctx.createGain();
    dsGain.gain.value = 0;
    dsSrc.connect(dsFilter);
    dsFilter.connect(dsGain);
    dsGain.connect(dest);
    this.driftSandFilter = dsFilter;
    this.driftSandGain = dsGain;

    // Handbrake / Drift on HARD ROAD (twin-sine tire screech ~850–950 Hz with wobble)
    const drGain = ctx.createGain();
    drGain.gain.value = 0;
    const drOscA = this.trackSource(ctx.createOscillator());
    drOscA.type = 'sine';
    drOscA.frequency.value = 865;
    const drOscB = this.trackSource(ctx.createOscillator());
    drOscB.type = 'sine';
    drOscB.frequency.value = 928;
    const drLfo = this.trackSource(ctx.createOscillator());
    drLfo.type = 'sine';
    drLfo.frequency.value = 13.5;
    const drLfoAmtA = ctx.createGain();
    drLfoAmtA.gain.value = 22;
    const drLfoAmtB = ctx.createGain();
    drLfoAmtB.gain.value = 28;
    drLfo.connect(drLfoAmtA);
    drLfo.connect(drLfoAmtB);
    drLfoAmtA.connect(drOscA.frequency);
    drLfoAmtB.connect(drOscB.frequency);
    const drMixA = ctx.createGain();
    drMixA.gain.value = 0.55;
    const drMixB = ctx.createGain();
    drMixB.gain.value = 0.45;
    drOscA.connect(drMixA);
    drOscB.connect(drMixB);
    drMixA.connect(drGain);
    drMixB.connect(drGain);
    drGain.connect(dest);
    drOscA.start();
    drOscB.start();
    drLfo.start();
    this.driftRoadGain = drGain;
    this.driftRoadOscA = drOscA;
    this.driftRoadOscB = drOscB;
    this.driftRoadLfo = drLfo;

    // Dedicated Nitrous Active Burn: turbine/jet whoosh (1400–3800 Hz) + harmonic whistle + sub-bass afterburner
    const njSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.3);
    const njFilter = ctx.createBiquadFilter();
    njFilter.type = 'bandpass';
    njFilter.frequency.value = 1800;
    njFilter.Q.value = 2.6;
    const njGain = ctx.createGain();
    njGain.gain.value = 0;
    njSrc.connect(njFilter);
    njFilter.connect(njGain);
    njGain.connect(dest);
    this.nitroJetFilter = njFilter;
    this.nitroJetGain = njGain;

    const nwOsc = this.trackSource(ctx.createOscillator());
    nwOsc.type = 'sine';
    nwOsc.frequency.value = 1750;
    const nwGain = ctx.createGain();
    nwGain.gain.value = 0;
    nwOsc.connect(nwGain);
    nwGain.connect(dest);
    nwOsc.start();
    this.nitroWhistleOsc = nwOsc;
    this.nitroWhistleGain = nwGain;

    const nsOsc = this.trackSource(ctx.createOscillator());
    nsOsc.type = 'sine';
    nsOsc.frequency.value = 48;
    const nsGain = ctx.createGain();
    nsGain.gain.value = 0;
    nsOsc.connect(nsGain);
    nsGain.connect(dest);
    nsOsc.start();
    this.nitroSubOsc = nsOsc;
    this.nitroSubGain = nsGain;

    // Airborne wind rush / barrel roll swoosh (350–950 Hz bandpass)
    const arSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 1.15);
    const arFilter = ctx.createBiquadFilter();
    arFilter.type = 'bandpass';
    arFilter.frequency.value = 520;
    arFilter.Q.value = 1.3;
    const arGain = ctx.createGain();
    arGain.gain.value = 0;
    arSrc.connect(arFilter);
    arFilter.connect(arGain);
    arGain.connect(dest);
    this.airRushFilter = arFilter;
    this.airRushGain = arGain;

    // Subtle player-only rear flag cloth flutter (soft bandpass white noise 650–1500 Hz)
    const flSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.55);
    const flFilter = ctx.createBiquadFilter();
    flFilter.type = 'bandpass';
    flFilter.frequency.value = 920;
    flFilter.Q.value = 1.65;
    const flGain = ctx.createGain();
    flGain.gain.value = 0;
    flSrc.connect(flFilter);
    flFilter.connect(flGain);
    flGain.connect(dest);
    this.flagFilter = flFilter;
    this.flagGain = flGain;

    // Continuous shallow-water wading wake hiss (bandpass 600–3200 Hz with wave-slap modulation)
    const wwSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 0.25);
    const wwFilter = ctx.createBiquadFilter();
    wwFilter.type = 'bandpass';
    wwFilter.frequency.value = 1450;
    wwFilter.Q.value = 0.85;
    const wwGain = ctx.createGain();
    wwGain.gain.value = 0;
    wwSrc.connect(wwFilter);
    wwFilter.connect(wwGain);
    wwGain.connect(dest);
    this.waterWakeFilter = wwFilter;
    this.waterWakeGain = wwGain;

    // Title Screen cutscene atmospheric wind bed, jumper air swoosh & hero rear flag flutter
    const cwSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 0.85);
    const cwFilter = ctx.createBiquadFilter();
    cwFilter.type = 'bandpass';
    cwFilter.frequency.value = 310;
    cwFilter.Q.value = 0.82;
    const cwGain = ctx.createGain();
    cwGain.gain.value = 0;
    cwSrc.connect(cwFilter);
    cwFilter.connect(cwGain);
    cwGain.connect(dest);
    this.cutsceneWindFilter = cwFilter;
    this.cutsceneWindGain = cwGain;

    const csSrc = this.createLoopSource(ctx, this.pinkBrownBuffer, 1.4);
    const csFilter = ctx.createBiquadFilter();
    csFilter.type = 'bandpass';
    csFilter.frequency.value = 540;
    csFilter.Q.value = 1.25;
    const csGain = ctx.createGain();
    csGain.gain.value = 0;
    csSrc.connect(csFilter);
    csFilter.connect(csGain);
    if (typeof ctx.createStereoPanner === 'function') {
      const csPan = ctx.createStereoPanner();
      csGain.connect(csPan);
      csPan.connect(dest);
      this.cutsceneSwooshPan = csPan;
    } else {
      csGain.connect(dest);
    }
    this.cutsceneSwooshFilter = csFilter;
    this.cutsceneSwooshGain = csGain;

    const cfSrc = this.createLoopSource(ctx, this.whiteNoiseBuffer, 1.05);
    const cfFilter = ctx.createBiquadFilter();
    cfFilter.type = 'bandpass';
    cfFilter.frequency.value = 880;
    cfFilter.Q.value = 1.55;
    const cfGain = ctx.createGain();
    cfGain.gain.value = 0;
    cfSrc.connect(cfFilter);
    cfFilter.connect(cfGain);
    cfGain.connect(dest);
    this.cutsceneFlagFilter = cfFilter;
    this.cutsceneFlagGain = cfGain;
  }

  private hardZeroGain(node: GainNode | null, now: number): void {
    if (!node) return;
    try {
      node.gain.cancelScheduledValues(now);
      node.gain.setValueAtTime(0, now);
    } catch {
      // ignore scheduling errors on closed context
    }
  }

  private silenceCutsceneLoopsImmediate(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.hardZeroGain(this.cutsceneHeroVoice?.outGain ?? null, now);
    for (const v of this.cutsceneJumperVoices) {
      this.hardZeroGain(v.outGain, now);
    }
    this.hardZeroGain(this.cutsceneWindGain, now);
    this.hardZeroGain(this.cutsceneSwooshGain, now);
    this.hardZeroGain(this.cutsceneFlagGain, now);
    this.cutsceneActive = false;
  }

  private silenceAllLoopsImmediate(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.hardZeroGain(this.playerVoice?.outGain ?? null, now);
    for (const rv of this.rivalVoices) {
      rv.assignedId = null;
      this.hardZeroGain(rv.outGain, now);
    }
    for (const z of ALL_AUDIO_ZONES) {
      this.hardZeroGain(this.ambientGains[z], now);
    }
    this.hardZeroGain(this.clearWindGain, now);
    this.hardZeroGain(this.clearAirGain, now);
    this.hardZeroGain(this.clearWhistleGain, now);
    this.hardZeroGain(this.clearHarmonicGain, now);
    this.hardZeroGain(this.sandstormGain, now);
    this.hardZeroGain(this.sandGaleGain, now);
    this.hardZeroGain(this.sandWhistleGain, now);
    this.hardZeroGain(this.sandHarmonicGain, now);
    this.hardZeroGain(this.sandGritGain, now);
    this.hardZeroGain(this.snowstormGain, now);
    this.hardZeroGain(this.snowGaleGain, now);
    this.hardZeroGain(this.snowWhistleGain, now);
    this.hardZeroGain(this.snowHarmonicGain, now);
    this.hardZeroGain(this.snowSleetGain, now);
    this.hardZeroGain(this.sandTireGain, now);
    this.hardZeroGain(this.sandPopGain, now);
    this.hardZeroGain(this.sandDragGain, now);
    this.hardZeroGain(this.hardHumGain, now);
    this.hardZeroGain(this.hardHissGain, now);
    this.hardZeroGain(this.snowCrunchGain, now);
    this.hardZeroGain(this.iceSkidGain, now);
    this.hardZeroGain(this.woodScrapeGain, now);
    this.hardZeroGain(this.steelScrapeGain, now);
    this.hardZeroGain(this.vehicleScrapeGain, now);
    this.hardZeroGain(this.burnoutSandGain, now);
    this.hardZeroGain(this.burnoutRoadGain, now);
    this.hardZeroGain(this.burnoutWhineGain, now);
    this.hardZeroGain(this.driftSandGain, now);
    this.hardZeroGain(this.driftRoadGain, now);
    this.hardZeroGain(this.nitroJetGain, now);
    this.hardZeroGain(this.nitroWhistleGain, now);
    this.hardZeroGain(this.nitroSubGain, now);
    this.hardZeroGain(this.airRushGain, now);
    this.hardZeroGain(this.flagGain, now);
    this.hardZeroGain(this.waterWakeGain, now);
    this.silenceCutsceneLoopsImmediate();
    this.prevBoosting = false;
    this.prevAirborne = false;
    this.airRevBlend = 0;
    this.landTorqueDipTimer = 0;
    this.decelPopCooldown = 0;
    this.lastUpdateTime = 0;
    this.lastWeather = 'clear';
    this.weatherClearSettleTimer = 0;
  }

  private applyWeatherIsolation(
    zone: AudioZone,
    weather: AudioWeatherMode,
    now: number,
    immediateAllInactive = false
  ): void {
    // Strictly isolate snowstorm vs sandstorm across biomes/weather modes
    if (zone === 'mountain_pass' || weather === 'blizzard') {
      this.hardZeroGain(this.sandstormGain, now);
      this.hardZeroGain(this.sandGaleGain, now);
      this.hardZeroGain(this.sandWhistleGain, now);
      this.hardZeroGain(this.sandHarmonicGain, now);
      this.hardZeroGain(this.sandGritGain, now);
      this.hardZeroGain(this.sandDragGain, now);
    }
    if (zone !== 'mountain_pass' || weather === 'sandstorm') {
      this.hardZeroGain(this.snowstormGain, now);
      this.hardZeroGain(this.snowGaleGain, now);
      this.hardZeroGain(this.snowWhistleGain, now);
      this.hardZeroGain(this.snowHarmonicGain, now);
      this.hardZeroGain(this.snowSleetGain, now);
      this.hardZeroGain(this.snowCrunchGain, now);
      this.hardZeroGain(this.iceSkidGain, now);
    }
    if (immediateAllInactive) {
      if (weather !== 'clear') {
        this.hardZeroGain(this.clearWindGain, now);
      } else {
        this.hardZeroGain(this.sandstormGain, now);
        this.hardZeroGain(this.snowstormGain, now);
        this.hardZeroGain(this.sandDragGain, now);
        this.hardZeroGain(this.snowCrunchGain, now);
        this.hardZeroGain(this.iceSkidGain, now);
      }
    }
  }

  private applyZoneIsolation(zone: AudioZone, now: number, ambientTargets?: Partial<Record<AudioZone, number>>): void {
    // Hard-zero all inactive zone ambient channels; smoothly crossfade active zone
    for (const z of ALL_AUDIO_ZONES) {
      const node = this.ambientGains[z];
      if (!node) continue;
      if (z === zone) {
        node.gain.setTargetAtTime(ambientTargets?.[z] ?? 0, now, ZONE_XFADE_TC);
      } else {
        node.gain.setTargetAtTime(0.0, now, ZONE_XFADE_TC);
      }
    }

    // Hard-zero inactive surface & guardrail scrape channels immediately on zone switch
    const surface = zoneToSurface(zone);
    if (surface === 'sand') {
      this.hardZeroGain(this.hardHumGain, now);
      this.hardZeroGain(this.hardHissGain, now);
      this.hardZeroGain(this.snowCrunchGain, now);
      this.hardZeroGain(this.iceSkidGain, now);
      this.hardZeroGain(this.burnoutRoadGain, now);
      this.hardZeroGain(this.burnoutWhineGain, now);
      this.hardZeroGain(this.driftRoadGain, now);
    } else {
      this.hardZeroGain(this.sandTireGain, now);
      this.hardZeroGain(this.sandPopGain, now);
      this.hardZeroGain(this.sandDragGain, now);
      this.hardZeroGain(this.burnoutSandGain, now);
      this.hardZeroGain(this.driftSandGain, now);
      if (zone !== 'mountain_pass') {
        this.hardZeroGain(this.snowCrunchGain, now);
        this.hardZeroGain(this.iceSkidGain, now);
      }
    }

    const railMat = zoneToGuardrailMaterial(zone);
    if (railMat === 'wood') {
      this.hardZeroGain(this.steelScrapeGain, now);
    } else {
      this.hardZeroGain(this.woodScrapeGain, now);
    }
  }

  public setDrivingActive(active: boolean): void {
    this.active = active;
    if (!this.ctx) return;
    if (!active) {
      this.silenceAllLoopsImmediate();
    }
  }

  public updateEngine(
    speedRatioOrFrame: number | EngineAudioFrame,
    isBoostingArg = false,
    isAirborneArg = false,
    stuntModeArg: 'none' | 'burnout' | 'rev' = 'none',
    revNormalizedArg = 0,
    blizzardBlendArg = 0
  ): void {
    if (!this.ctx || !this.playerVoice || !this.active || this.ctx.state !== 'running') {
      return;
    }

    const frame: EngineAudioFrame =
      typeof speedRatioOrFrame === 'object'
        ? speedRatioOrFrame
        : {
            speedRatio: speedRatioOrFrame,
            speedMps: Math.max(0, speedRatioOrFrame) * 48,
            throttle: stuntModeArg !== 'none' || isBoostingArg ? 1 : speedRatioOrFrame > 0.08 ? 0.72 : 0,
            isBraking: false,
            isBoosting: isBoostingArg,
            isAirborne: isAirborneArg,
            isHandbraking: false,
            slipRatio: 0,
            stuntMode: stuntModeArg,
            revNormalized: revNormalizedArg,
            blizzardBlend: blizzardBlendArg,
            angularRollSpeed: 0,
            zone: this.activeZone,
            vehicleType: this.activeVehicleType,
          };

    const now = this.ctx.currentTime;
    const dt =
      this.lastUpdateTime > 0 ? Math.max(0.008, Math.min(0.1, now - this.lastUpdateTime)) : 0.016;
    this.lastUpdateTime = now;
    const zone = frame.zone;
    const surface = zoneToSurface(zone);
    const vehicleType = normalizeAudioVehicleType(frame.vehicleType);

    if (vehicleType !== this.activeVehicleType && this.compressor) {
      this.activeVehicleType = vehicleType;
      if (this.playerVoice) this.disposeVoice(this.playerVoice);
      this.playerVoice = this.createEngineVoice(this.ctx, vehicleType, false, this.compressor);
    }

    const prevZone = this.lastZone;
    const zoneChanged = zone !== prevZone;
    this.activeZone = zone;
    this.lastZone = zone;
    const weather = resolveAudioWeather(zone, frame.blizzardBlend);
    const weatherChanged = weather !== this.lastWeather;
    this.lastWeather = weather;

    const preset = ENGINE_PRESETS[vehicleType];
    const speedRatio = Math.max(0, Math.min(1.4, frame.speedRatio));
    const revBoost = frame.stuntMode !== 'none' ? 0.25 + frame.revNormalized * 0.55 : 0;
    const effectiveSpeedRatio = Math.max(speedRatio, revBoost);

    // Track airborne rev-up and crisp landing load-torque drop
    if (frame.isAirborne) {
      this.airRevBlend = Math.min(1, this.airRevBlend + dt * 2.8);
    } else {
      if (this.prevAirborne) {
        this.landTorqueDipTimer = 0.16;
      }
      this.airRevBlend = Math.max(0, this.airRevBlend - dt * 11.0);
    }
    this.prevAirborne = frame.isAirborne;
    if (this.landTorqueDipTimer > 0) {
      this.landTorqueDipTimer = Math.max(0, this.landTorqueDipTimer - dt);
    }

    // Organic multi-rate breathing (pitch +/-2.5%, gain +/-15%) + airborne rev-up / 15 Hz limiter bounce
    const organic = computeOrganicEngineMod(now, effectiveSpeedRatio, 0);
    const airRev = computeAirborneRevState(this.airRevBlend, now);
    const landTorqueMul = this.landTorqueDipTimer > 0 ? 1 - 0.11 * (this.landTorqueDipTimer / 0.16) : 1;

    // 1. Distinct vehicle engine topology (NO gear shifting, alive & breathing)
    let f0 = computeEngineFrequency(preset, effectiveSpeedRatio, frame.isBoosting);
    if (frame.stuntMode === 'burnout') {
      f0 = Math.max(f0, preset.minFreq + (preset.maxFreq - preset.minFreq) * (0.58 + frame.revNormalized * 0.34));
    }
    if (frame.stuntMode === 'rev') {
      f0 = Math.max(f0, preset.minFreq + (preset.maxFreq - preset.minFreq) * (0.64 + frame.revNormalized * 0.36));
    }
    f0 = f0 * organic.pitchMul * airRev.pitchBoostMul * landTorqueMul;

    const filterHz = computeThrottleFilterFreq(
      preset,
      effectiveSpeedRatio,
      frame.throttle,
      frame.isBoosting || frame.stuntMode !== 'none' || frame.isAirborne,
      frame.isBraking || (frame.throttle < 0.08 && speedRatio > 0.1 && !frame.isAirborne)
    );
    const baseVol =
      preset.baseVolume +
      Math.min(0.08, effectiveSpeedRatio * 0.06) +
      (frame.isBoosting ? preset.boostBarkGain : 0) +
      (frame.stuntMode !== 'none' ? 0.05 : 0);
    const vol = Math.min(0.36, Math.max(0.01, baseVol * organic.gainMul * airRev.limiterGainMul));

    const freqTc = this.airRevBlend > 0.5 ? 0.018 : 0.032;
    const volTc = this.airRevBlend > 0.5 ? 0.012 : 0.035;
    this.playerVoice.drive({
      now,
      f0,
      speedRatio: effectiveSpeedRatio,
      throttle: frame.throttle,
      isBoosting: frame.isBoosting,
      isAirborne: frame.isAirborne,
      isBrakingOrCoasting: frame.isBraking || (frame.throttle < 0.08 && speedRatio > 0.1),
      filterHz: filterHz * (0.94 + organic.pitchMul * 0.06),
      gain: vol,
      freqTc,
      volTc,
    });

    // Vehicle-specific off-throttle transients: Dirt Bike decel crackles & Buggy turbo blow-off chirp
    if (this.decelPopCooldown > 0) this.decelPopCooldown = Math.max(0, this.decelPopCooldown - dt);
    const isDecel =
      !frame.isAirborne &&
      !frame.isBoosting &&
      frame.stuntMode === 'none' &&
      speedRatio > 0.2 &&
      (frame.isBraking || (frame.throttle < 0.12 && this.prevThrottle >= 0.05));
    if (vehicleType === 'desert-bike' && isDecel && this.decelPopCooldown <= 0) {
      this.playExhaustPop(0.45 + Math.random() * 0.5, true);
      this.decelPopCooldown = 0.065 + Math.random() * 0.14;
    } else if (
      vehicleType === 'buggy' &&
      !frame.isBoosting &&
      this.prevThrottle > 0.65 &&
      frame.throttle < 0.15 &&
      speedRatio > 0.28
    ) {
      this.playTurboBov();
    } else if (
      vehicleType === 'trophy-truck' &&
      !frame.isBoosting &&
      this.prevThrottle > 0.6 &&
      frame.throttle < 0.14 &&
      speedRatio > 0.3 &&
      this.decelPopCooldown <= 0
    ) {
      this.playExhaustPop(0.42 + Math.random() * 0.4, false);
      this.decelPopCooldown = 0.18 + Math.random() * 0.22;
    }
    this.prevThrottle = frame.throttle;

    // Dedicated Nitrous Ignition burst & Release backfire (1–2 sharp pops)
    if (frame.isBoosting && !this.prevBoosting) {
      this.playNitroIgnition();
    } else if (!frame.isBoosting && this.prevBoosting && speedRatio > 0.15) {
      this.playExhaustPop(0.95, true);
      if (Math.random() < 0.72) {
        this.playExhaustPop(0.62, true, 0.085 + Math.random() * 0.055);
      }
    }
    this.prevBoosting = frame.isBoosting;

    // 2. Strictly isolated zone ambient beds + Weather/Aeolian wind-whistle channels
    const windSpeedNorm = Math.min(1, speedRatio);
    const ambTargets: Record<AudioZone, number> = {
      desert_canyon: 0.045 + windSpeedNorm * 0.065,
      desert_village: 0.04 + windSpeedNorm * 0.055,
      dragon_valley: 0.085 + windSpeedNorm * 0.05,
      mountain_pass: 0.055 + windSpeedNorm * 0.075,
    };

    if (zoneChanged) {
      this.applyZoneIsolation(zone, now, ambTargets);
      const modeJump = zone === 'mountain_pass' || prevZone === 'mountain_pass';
      if (modeJump) {
        for (const z of ALL_AUDIO_ZONES) {
          if (z !== zone) {
            this.hardZeroGain(this.ambientGains[z], now);
          }
        }
      }
      this.applyWeatherIsolation(zone, weather, now, modeJump);
    } else {
      for (const z of ALL_AUDIO_ZONES) {
        const node = this.ambientGains[z];
        if (!node) continue;
        node.gain.setTargetAtTime(z === zone ? ambTargets[z] : 0.0, now, ZONE_XFADE_TC);
      }
    }

    if (weatherChanged) {
      if (weather === 'clear') {
        this.weatherClearSettleTimer = 0;
      }
      this.applyWeatherIsolation(zone, weather, now, false);
    }

    if (zone === 'desert_canyon' && this.canyonWindFilter) {
      this.canyonWindFilter.frequency.setTargetAtTime(220 + windSpeedNorm * 310, now, 0.1);
    } else if (zone === 'desert_village' && this.villageWindFilter) {
      this.villageWindFilter.frequency.setTargetAtTime(220 + windSpeedNorm * 280, now, 0.1);
    } else if (zone === 'dragon_valley') {
      this.dragonRumbleFilter?.frequency.setTargetAtTime(60 + windSpeedNorm * 28, now, 0.12);
      this.dragonRumbleOsc?.frequency.setTargetAtTime(52 + Math.sin(now * 0.7) * 5, now, 0.15);
      this.dragonAshFilter?.frequency.setTargetAtTime(310 + windSpeedNorm * 360 + frame.blizzardBlend * 180, now, 0.12);
    } else if (zone === 'mountain_pass' && this.mountainWindFilter) {
      this.mountainWindFilter.frequency.setTargetAtTime(
        260 + windSpeedNorm * 320,
        now,
        0.1
      );
      this.mountainWindFilter.Q.setTargetAtTime(1.1, now, 0.12);
    }

    // Aeolian wind whistle + rushing gale crossfade (0.25s time constant) + hard-zero isolation
    const wind = computeWindWhistleState({
      zone,
      stormBlend: frame.blizzardBlend,
      speedRatio,
      speedMps: frame.speedMps,
      timeSec: now,
    });
    this.clearWindGain?.gain.setTargetAtTime(weather === 'clear' ? 1.0 : 0.0, now, WEATHER_XFADE_TC);
    this.sandstormGain?.gain.setTargetAtTime(weather === 'sandstorm' ? 1.0 : 0.0, now, WEATHER_XFADE_TC);
    this.snowstormGain?.gain.setTargetAtTime(weather === 'blizzard' ? 1.0 : 0.0, now, WEATHER_XFADE_TC);

    if (weather === 'clear') {
      this.weatherClearSettleTimer += dt;
      if (this.weatherClearSettleTimer >= 0.9 && frame.blizzardBlend < 0.01) {
        this.hardZeroGain(this.sandstormGain, now);
        this.hardZeroGain(this.snowstormGain, now);
        this.hardZeroGain(this.sandDragGain, now);
        this.hardZeroGain(this.snowCrunchGain, now);
        this.hardZeroGain(this.iceSkidGain, now);
      }
    } else {
      this.weatherClearSettleTimer = 0;
    }

    if (weather === 'clear') {
      this.clearAirFilter?.frequency.setTargetAtTime(wind.clearAirHz, now, 0.08);
      this.clearAirGain?.gain.setTargetAtTime(wind.clearAirGain, now, 0.12);
      this.clearWhistleFilter?.frequency.setTargetAtTime(wind.clearWhistleHz, now, 0.07);
      this.clearWhistleFilter?.Q.setTargetAtTime(wind.clearWhistleQ, now, 0.1);
      this.clearWhistleGain?.gain.setTargetAtTime(wind.clearWhistleGain, now, 0.12);
      this.clearWhistleOsc?.frequency.setTargetAtTime(wind.clearWhistleHz, now, 0.07);
      this.clearHarmonicFilter?.frequency.setTargetAtTime(wind.clearWhistleHz * 1.15, now, 0.08);
      this.clearHarmonicGain?.gain.setTargetAtTime(wind.clearHarmonicGain, now, 0.12);
    } else if (weather === 'sandstorm') {
      this.sandGaleFilter?.frequency.setTargetAtTime(wind.sandGaleHz, now, 0.09);
      this.sandGaleGain?.gain.setTargetAtTime(wind.sandGaleGain, now, 0.12);
      this.sandWhistleFilter?.frequency.setTargetAtTime(wind.sandWhistleHz, now, 0.07);
      this.sandWhistleFilter?.Q.setTargetAtTime(wind.sandWhistleQ, now, 0.1);
      this.sandWhistleGain?.gain.setTargetAtTime(wind.sandWhistleGain, now, 0.12);
      this.sandWhistleOsc?.frequency.setTargetAtTime(wind.sandWhistleHz, now, 0.07);
      this.sandHarmonicFilter?.frequency.setTargetAtTime(wind.sandWhistleHz * 1.15, now, 0.08);
      this.sandHarmonicGain?.gain.setTargetAtTime(wind.sandHarmonicGain, now, 0.12);
      this.sandGritFilter?.frequency.setTargetAtTime(wind.sandGritHz, now, 0.07);
      this.sandGritGain?.gain.setTargetAtTime(wind.sandGritGain, now, 0.09);
    } else {
      this.snowGaleFilter?.frequency.setTargetAtTime(wind.snowGaleHz, now, 0.09);
      this.snowGaleGain?.gain.setTargetAtTime(wind.snowGaleGain, now, 0.12);
      this.snowWhistleFilter?.frequency.setTargetAtTime(wind.snowWhistleHz, now, 0.07);
      this.snowWhistleFilter?.Q.setTargetAtTime(wind.snowWhistleQ, now, 0.1);
      this.snowWhistleGain?.gain.setTargetAtTime(wind.snowWhistleGain, now, 0.12);
      this.snowWhistleOsc?.frequency.setTargetAtTime(wind.snowWhistleHz, now, 0.07);
      this.snowHarmonicFilter?.frequency.setTargetAtTime(wind.snowWhistleHz * 1.15, now, 0.08);
      this.snowHarmonicGain?.gain.setTargetAtTime(wind.snowHarmonicGain, now, 0.12);
      this.snowSleetFilter?.frequency.setTargetAtTime(wind.snowSleetHz, now, 0.06);
      this.snowSleetGain?.gain.setTargetAtTime(wind.snowSleetGain, now, 0.045);
    }

    // 3. Strictly isolated surface-reactive tires & storm snow/ice/sand-drag channels
    const isBurnout = frame.stuntMode === 'burnout' && !frame.isAirborne;
    const isSliding =
      !frame.isAirborne &&
      !isBurnout &&
      speedRatio > 0.16 &&
      (frame.isHandbraking || frame.slipRatio > 0.3);
    const slideAmt = isSliding
      ? Math.min(1, Math.max(frame.isHandbraking ? 0.65 : 0, frame.slipRatio))
      : 0;
    const inWaterNow = Boolean(frame.inWater && !frame.isAirborne && frame.speedMps > 0.8);
    const grounded = !frame.isAirborne && speedRatio > 0.03 && !inWaterNow;
    const stormSurf = computeStormSurfaceState({
      zone,
      stormBlend: frame.blizzardBlend,
      speedRatio,
      grounded,
      isSliding,
      isBraking: frame.isBraking,
      slideAmt,
      timeSec: now,
    });

    if (inWaterNow) {
      const wNorm = Math.min(1, frame.speedMps / 28);
      const depthNorm = Math.min(1, Math.max(0.25, (frame.waterDepth ?? 0.25) / 0.85));
      const slap = 0.68 + 0.32 * Math.sin(now * (7.5 + wNorm * 9.5) + Math.sin(now * 2.9) * 1.4);
      const wakeFreq = 650 + wNorm * 2250 + slap * 280;
      this.waterWakeFilter?.frequency.setTargetAtTime(Math.min(3200, wakeFreq), now, 0.055);
      this.waterWakeGain?.gain.setTargetAtTime((0.11 + wNorm * 0.18) * depthNorm * slap, now, 0.06);
      this.sandTireGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sandPopGain?.gain.setTargetAtTime(0, now, 0.08);
      this.sandDragGain?.gain.setTargetAtTime(0, now, 0.08);
      this.hardHumGain?.gain.setTargetAtTime(0, now, 0.08);
      this.hardHissGain?.gain.setTargetAtTime(0, now, 0.08);
      this.snowCrunchGain?.gain.setTargetAtTime(0, now, 0.08);
      this.iceSkidGain?.gain.setTargetAtTime(0, now, 0.08);
    } else {
      this.waterWakeGain?.gain.setTargetAtTime(0, now, 0.09);
      if (surface === 'sand') {
        const sVol = grounded ? Math.min(0.18, 0.03 + speedRatio * 0.13) : 0;
        const pVol = grounded ? Math.min(0.1, 0.015 + speedRatio * 0.075) : 0;
        this.sandTireFilter?.frequency.setTargetAtTime(160 + speedRatio * 280, now, 0.08);
        this.sandTireGain?.gain.setTargetAtTime(sVol, now, 0.09);
        this.sandPopFilter?.frequency.setTargetAtTime(900 + speedRatio * 800, now, 0.08);
        this.sandPopGain?.gain.setTargetAtTime(pVol, now, 0.09);
        this.sandDragFilter?.frequency.setTargetAtTime(stormSurf.sandDragHz, now, 0.08);
        this.sandDragGain?.gain.setTargetAtTime(stormSurf.sandDragGain, now, WEATHER_XFADE_TC);
        this.hardHumGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
        this.hardHissGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
        this.snowCrunchGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
        this.iceSkidGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
      } else {
        const hVol = grounded ? Math.min(0.13, 0.02 + speedRatio * 0.1) * stormSurf.hardRoadClearScale : 0;
        const hissVol = grounded ? Math.min(0.085, 0.01 + speedRatio * 0.07) * stormSurf.hardRoadClearScale : 0;
        this.hardHumFilter?.frequency.setTargetAtTime(185 + speedRatio * 305, now, 0.08);
        this.hardHumGain?.gain.setTargetAtTime(hVol, now, WEATHER_XFADE_TC);
        this.hardHissFilter?.frequency.setTargetAtTime(1050 + speedRatio * 1250, now, 0.08);
        this.hardHissGain?.gain.setTargetAtTime(hissVol, now, WEATHER_XFADE_TC);
        this.snowCrunchFilter?.frequency.setTargetAtTime(stormSurf.snowCrunchHz, now, 0.055);
        this.snowCrunchGain?.gain.setTargetAtTime(stormSurf.snowCrunchGain, now, 0.045);
        this.iceSkidFilter?.frequency.setTargetAtTime(stormSurf.iceSkidHz, now, 0.045);
        this.iceSkidGain?.gain.setTargetAtTime(stormSurf.iceSkidGain, now, 0.05);
        this.sandTireGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
        this.sandPopGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
        this.sandDragGain?.gain.setTargetAtTime(0, now, ZONE_XFADE_TC);
      }
    }

    // 4. Burnouts (strictly surface-matched)
    if (isBurnout && surface === 'sand') {
      this.burnoutSandFilter?.frequency.setTargetAtTime(340 + frame.revNormalized * 460, now, 0.06);
      this.burnoutSandGain?.gain.setTargetAtTime(0.22 + frame.revNormalized * 0.08, now, 0.05);
      this.burnoutRoadGain?.gain.setTargetAtTime(0, now, 0.05);
      this.burnoutWhineGain?.gain.setTargetAtTime(0, now, 0.05);
    } else if (isBurnout && surface === 'hard_road') {
      this.burnoutRoadFilter?.frequency.setTargetAtTime(1050 + frame.revNormalized * 550, now, 0.06);
      this.burnoutRoadGain?.gain.setTargetAtTime(0.15 + frame.revNormalized * 0.06, now, 0.05);
      this.burnoutWhineOsc?.frequency.setTargetAtTime(775 + frame.revNormalized * 85, now, 0.06);
      this.burnoutWhineGain?.gain.setTargetAtTime(0.065 + frame.revNormalized * 0.035, now, 0.05);
      this.burnoutSandGain?.gain.setTargetAtTime(0, now, 0.05);
    } else {
      this.burnoutSandGain?.gain.setTargetAtTime(0, now, 0.07);
      this.burnoutRoadGain?.gain.setTargetAtTime(0, now, 0.07);
      this.burnoutWhineGain?.gain.setTargetAtTime(0, now, 0.07);
    }

    // 5. Handbrake / Drift (twin-sine screech on clear hard_road, attenuated in blizzard in favor of icy skid; sand slide hiss on sand)
    if (isSliding && surface === 'hard_road') {
      const pitchShift = (speedRatio * 0.45 + slideAmt * 0.35) * 65;
      this.driftRoadOscA?.frequency.setTargetAtTime(848 + pitchShift, now, 0.05);
      this.driftRoadOscB?.frequency.setTargetAtTime(912 + pitchShift * 1.06, now, 0.05);
      this.driftRoadLfo?.frequency.setTargetAtTime(12 + slideAmt * 7, now, 0.06);
      this.driftRoadGain?.gain.setTargetAtTime((0.045 + slideAmt * 0.07) * stormSurf.hardDriftClearScale, now, 0.05);
      this.driftSandGain?.gain.setTargetAtTime(0, now, 0.06);
    } else if (isSliding && surface === 'sand') {
      this.driftSandFilter?.frequency.setTargetAtTime(520 + slideAmt * 420, now, 0.06);
      this.driftSandGain?.gain.setTargetAtTime(0.08 + slideAmt * 0.14, now, 0.05);
      this.driftRoadGain?.gain.setTargetAtTime(0, now, 0.06);
    } else {
      this.driftRoadGain?.gain.setTargetAtTime(0, now, 0.07);
      this.driftSandGain?.gain.setTargetAtTime(0, now, 0.07);
    }

    // 6. Dedicated Nitrous Active Burn: turbine/jet whoosh (1400–3800 Hz) + harmonic whistle + sub-bass afterburner
    if (frame.isBoosting) {
      const sNorm = Math.min(1, speedRatio);
      const sweepHz = 1400 + sNorm * 2050 + Math.sin(now * 10.5) * 320;
      this.nitroJetFilter?.frequency.setTargetAtTime(Math.max(1400, Math.min(3800, sweepHz)), now, 0.05);
      this.nitroJetGain?.gain.setTargetAtTime(0.16 + sNorm * 0.075, now, 0.04);
      this.nitroWhistleOsc?.frequency.setTargetAtTime(1650 + sNorm * 950 + Math.sin(now * 6.5) * 45, now, 0.06);
      this.nitroWhistleGain?.gain.setTargetAtTime(0.022 + sNorm * 0.018, now, 0.045);
      this.nitroSubOsc?.frequency.setTargetAtTime(46 + sNorm * 16 + Math.sin(now * 18) * 3, now, 0.04);
      this.nitroSubGain?.gain.setTargetAtTime(0.18 + sNorm * 0.07, now, 0.04);
    } else {
      this.nitroJetGain?.gain.setTargetAtTime(0, now, 0.065);
      this.nitroWhistleGain?.gain.setTargetAtTime(0, now, 0.06);
      this.nitroSubGain?.gain.setTargetAtTime(0, now, 0.07);
    }

    // 7. Airborne wind rush & Barrel Roll dynamic swoosh (350–950 Hz)
    if (frame.isAirborne) {
      const spinNorm = Math.min(1, Math.abs(frame.angularRollSpeed) / 7.5);
      const swooshPulse = spinNorm > 0.05 ? 0.55 + 0.45 * Math.sin(now * (7.5 + spinNorm * 10)) : 1.0;
      const rushFreq = 360 + Math.min(1, speedRatio) * 260 + spinNorm * 340 * swooshPulse;
      const rushVol = (0.07 + Math.min(0.08, speedRatio * 0.07) + spinNorm * 0.13) * swooshPulse;
      this.airRushFilter?.frequency.setTargetAtTime(Math.min(950, rushFreq), now, 0.04);
      this.airRushGain?.gain.setTargetAtTime(rushVol, now, 0.045);
    } else {
      this.airRushGain?.gain.setTargetAtTime(0, now, 0.07);
    }

    // 8. Subtle rear flag cloth flutter (Player vehicle ONLY — never on rivals)
    const flag = computeFlagFlutter(frame.speedMps, now);
    if (flag.active) {
      this.flagFilter?.frequency.setTargetAtTime(flag.filterHz, now, 0.025);
      this.flagGain?.gain.setTargetAtTime(flag.gain, now, 0.018);
    } else {
      this.flagGain?.gain.setTargetAtTime(0, now, 0.06);
    }
  }

  public updateRivalsAudio(rivals: readonly RivalAudioSample[]): void {
    if (!this.ctx || !this.active || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Pick up to MAX_RIVAL_VOICES closest vehicles strictly within 45m
    const nearby = rivals
      .filter((r) => r.distance < 45)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_RIVAL_VOICES);

    const usedVoiceIdx = new Set<number>();
    const assignedSamples = new Set<string>();

    // Reuse existing voice assignments first so pitches glide smoothly without pops
    for (let sIdx = 0; sIdx < nearby.length; sIdx++) {
      const sample = nearby[sIdx];
      const existingIdx = this.rivalVoices.findIndex(
        (v, i) => !usedVoiceIdx.has(i) && v.assignedId === sample.id
      );
      if (existingIdx !== -1) {
        usedVoiceIdx.add(existingIdx);
        assignedSamples.add(sample.id);
        this.rivalVoices[existingIdx] = this.driveRivalVoice(
          this.rivalVoices[existingIdx],
          sample,
          now
        );
      }
    }

    // Assign remaining nearby rivals to free pooled voices
    for (let sIdx = 0; sIdx < nearby.length; sIdx++) {
      const sample = nearby[sIdx];
      if (assignedSamples.has(sample.id)) continue;
      const freeIdx = this.rivalVoices.findIndex((_, i) => !usedVoiceIdx.has(i));
      if (freeIdx === -1) break;
      usedVoiceIdx.add(freeIdx);
      const voice = this.rivalVoices[freeIdx];
      voice.assignedId = sample.id;
      this.rivalVoices[freeIdx] = this.driveRivalVoice(voice, sample, now);
    }

    // Silence any unused pooled rival voices immediately
    for (let i = 0; i < this.rivalVoices.length; i++) {
      if (!usedVoiceIdx.has(i)) {
        this.rivalVoices[i].assignedId = null;
        this.rivalVoices[i].outGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  private driveRivalVoice(voice: EngineVoice, sample: RivalAudioSample, now: number): EngineVoice {
    const vType = normalizeAudioVehicleType(sample.vehicleType);
    const preset = ENGINE_PRESETS[vType];
    const activeVoice = this.compressor
      ? this.ensureVoiceTopology(voice, vType, true, this.compressor)
      : voice;

    const prox = computeProximityAudio(sample.relRightX, sample.distance, sample.closingSpeed, 45);
    let seed = 0;
    for (let i = 0; i < sample.id.length; i++) seed += sample.id.charCodeAt(i) * (i + 1);
    const organic = computeOrganicEngineMod(now, sample.speedRatio, (seed % 97) * 0.17);
    const f0 =
      computeEngineFrequency(preset, sample.speedRatio, sample.isBoosting) *
      prox.dopplerRatio *
      organic.pitchMul;
    const filterHz = computeThrottleFilterFreq(
      preset,
      sample.speedRatio,
      sample.isBoosting ? 1.0 : 0.72,
      sample.isBoosting,
      false
    );
    // Keep rival engines lively yet slightly recessed behind the player's own vehicle
    const gainVal = Math.min(0.19, prox.gain * preset.baseVolume * 0.92 * organic.gainMul);

    activeVoice.drive({
      now,
      f0,
      speedRatio: sample.speedRatio,
      throttle: sample.isBoosting ? 1.0 : 0.72,
      isBoosting: sample.isBoosting,
      isAirborne: false,
      isBrakingOrCoasting: false,
      filterHz: Math.min(2200, filterHz * 0.9),
      gain: gainVal,
      freqTc: 0.04,
      volTc: 0.045,
      pan: prox.pan,
    });
    return activeVoice;
  }

  public updateTitleCutsceneAudio(frame: TitleCutsceneAudioFrame): void {
    if (!this.ctx || !this.compressor || this.ctx.state !== 'running' || this.muted || this.active) {
      return;
    }
    this.cutsceneActive = true;
    const now = this.ctx.currentTime;
    const fadeMul = Math.max(0.05, 1 - frame.loopFade * 0.92);

    // Atmospheric title screen canyon breeze
    this.cutsceneWindFilter?.frequency.setTargetAtTime(
      260 + Math.sin(now * 0.45) * 65 + (frame.isHeroShot ? 25 : 70),
      now,
      0.15
    );
    this.cutsceneWindGain?.gain.setTargetAtTime(0.055 * fadeMul, now, 0.12);

    // Parked hero vehicle idle signature matching currently selected vehicle type
    if (this.cutsceneHeroVoice) {
      const heroType = normalizeAudioVehicleType(frame.heroVehicleType);
      this.cutsceneHeroVoice = this.ensureVoiceTopology(
        this.cutsceneHeroVoice,
        heroType,
        true,
        this.compressor
      );
      const heroPreset = ENGINE_PRESETS[heroType];
      const heroOrg = computeOrganicEngineMod(now, 0.12, 4.2);
      const heroProx = computeProximityAudio(frame.heroRelRightX, frame.heroDistance, 0, 55);
      const idleBoost = frame.isHeroShot ? 1.0 : 0.28;
      this.cutsceneHeroVoice.drive({
        now,
        f0: heroPreset.minFreq * (1.03 + (heroType === 'trophy-truck' ? 0.04 : 0)) * heroOrg.pitchMul,
        speedRatio: 0.06,
        throttle: 0.08,
        isBoosting: false,
        isAirborne: false,
        isBrakingOrCoasting: false,
        filterHz: heroPreset.filterClosedHz * (frame.isHeroShot ? 1.45 : 1.15),
        gain: Math.min(0.14, heroPreset.baseVolume * 0.72 * heroProx.gain * idleBoost * heroOrg.gainMul * fadeMul),
        freqTc: 0.06,
        volTc: 0.08,
        pan: heroProx.pan,
      });
    }

    // Gentle breeze cloth flag flutter on hero vehicle (swells subtly in Rear Flag Shot 3)
    const flagBreeze = frame.isRearFlagShot ? 0.024 : frame.isHeroShot ? 0.011 : 0.004;
    const flapEnv = Math.pow(
      Math.max(0, (Math.sin(now * Math.PI * 2 * 9.5) * 0.6 + Math.sin(now * Math.PI * 2 * 13.7) * 0.4 + 1) * 0.5),
      1.5
    );
    this.cutsceneFlagFilter?.frequency.setTargetAtTime(760 + flapEnv * 480, now, 0.03);
    this.cutsceneFlagGain?.gain.setTargetAtTime(flagBreeze * (0.4 + flapEnv * 0.85) * fadeMul, now, 0.03);

    // Twin ramp-jumping stunt vehicles synced frame-for-frame to motion, distance & stereo pan
    let airPeak = 0;
    let airPan = 0;
    for (let i = 0; i < 2; i++) {
      const j = frame.jumpers[i];
      if (!this.cutsceneJumperVoices[i]) continue;
      const jType = normalizeAudioVehicleType(j.vehicleType);
      this.cutsceneJumperVoices[i] = this.ensureVoiceTopology(
        this.cutsceneJumperVoices[i],
        jType,
        true,
        this.compressor
      );
      const jPreset = ENGINE_PRESETS[jType];
      const prox = computeProximityAudio(j.relRightX, j.distance, j.closingSpeed, 85);
      const org = computeOrganicEngineMod(now, j.speedRatio, i * 2.1 + 0.7);
      const airRev = computeAirborneRevState(j.isAirborne ? 0.82 : 0, now + i * 0.13);
      const f0 =
        computeEngineFrequency(jPreset, j.speedRatio, j.isBoosting) *
        prox.dopplerRatio *
        org.pitchMul *
        airRev.pitchBoostMul;
      const filterHz = computeThrottleFilterFreq(
        jPreset,
        j.speedRatio,
        j.isBoosting ? 1 : 0.8,
        j.isBoosting || j.isAirborne,
        false
      );
      const gainMul = frame.isHeroShot ? 0.18 : 1.0;
      const vol = Math.min(
        0.22,
        jPreset.baseVolume * prox.gain * 1.15 * gainMul * org.gainMul * airRev.limiterGainMul * fadeMul
      );
      this.cutsceneJumperVoices[i].drive({
        now,
        f0,
        speedRatio: j.speedRatio,
        throttle: j.isBoosting ? 1 : 0.82,
        isBoosting: j.isBoosting,
        isAirborne: j.isAirborne,
        isBrakingOrCoasting: false,
        filterHz,
        gain: vol,
        freqTc: j.isAirborne ? 0.025 : 0.04,
        volTc: j.isAirborne ? 0.02 : 0.05,
        pan: prox.pan,
      });

      if (j.isAirborne && prox.gain * gainMul > airPeak) {
        airPeak = prox.gain * gainMul;
        airPan = prox.pan;
      }
    }

    // Overhead airborne wind swoosh while cutscene jumpers soar above camera
    if (airPeak > 0.02) {
      this.cutsceneSwooshFilter?.frequency.setTargetAtTime(420 + airPeak * 520, now, 0.06);
      this.cutsceneSwooshGain?.gain.setTargetAtTime(Math.min(0.16, airPeak * 0.19) * fadeMul, now, 0.06);
      this.cutsceneSwooshPan?.pan.setTargetAtTime(airPan, now, 0.06);
    } else {
      this.cutsceneSwooshGain?.gain.setTargetAtTime(0, now, 0.1);
    }
  }

  public stopTitleCutsceneAudio(): void {
    this.silenceCutsceneLoopsImmediate();
  }

  public playTitleCutsceneLanding(pan: number, distance: number, inWater = false): void {
    if (!this.ctx || !this.compressor || this.muted || this.active) return;
    const prox = computeProximityAudio(pan * 10, distance, 0, 75);
    if (prox.gain < 0.06) return;
    if (inWater) {
      this.playWaterEntrySplash(28, 0.45);
      return;
    }
    this.playLand(Math.min(1.25, 0.65 + prox.gain * 0.9));
  }

  public updateVehicleScrape(active: boolean, relSlideSpeed: number): void {
    if (!this.ctx || !this.vehicleScrapeGain || !this.vehicleScrapeFilter) return;
    const now = this.ctx.currentTime;
    if (!active || !this.active || relSlideSpeed < 0.8) {
      this.vehicleScrapeGain.gain.setTargetAtTime(0, now, 0.04);
      return;
    }
    const norm = Math.min(1, relSlideSpeed / 22);
    const freq = 1150 + norm * 1600 + Math.sin(now * 37) * 90;
    this.vehicleScrapeFilter.frequency.setTargetAtTime(freq, now, 0.04);
    this.vehicleScrapeGain.gain.setTargetAtTime(0.08 + norm * 0.14, now, 0.035);
  }

  public updateGuardrailScrape(
    active: boolean,
    slideSpeed: number,
    material: GuardrailMaterial = zoneToGuardrailMaterial(this.activeZone)
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (!active || !this.active || slideSpeed < 0.8) {
      this.woodScrapeGain?.gain.setTargetAtTime(0, now, 0.04);
      this.steelScrapeGain?.gain.setTargetAtTime(0, now, 0.04);
      return;
    }
    const norm = Math.min(1, slideSpeed / 28);
    if (material === 'steel') {
      // Mountain Pass steel guardrail screech (1400–3200 Hz high-Q bandpass)
      this.hardZeroGain(this.woodScrapeGain, now);
      this.steelScrapeFilter?.frequency.setTargetAtTime(1450 + norm * 1700, now, 0.045);
      this.steelScrapeGain?.gain.setTargetAtTime(0.075 + norm * 0.145, now, 0.035);
    } else {
      // Endless Race wooden guardrail splintering rub (250–650 Hz with rapid stutter)
      this.hardZeroGain(this.steelScrapeGain, now);
      this.woodScrapeFilter?.frequency.setTargetAtTime(260 + norm * 370, now, 0.05);
      this.woodScrapeLfo?.frequency.setTargetAtTime(20 + norm * 24, now, 0.05);
      this.woodScrapeGain?.gain.setTargetAtTime(0.095 + norm * 0.155, now, 0.035);
    }
  }

  public playVehicleImpact(otherVehicleType: AudioVehicleType, relSpeed = 12): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const intensity = Math.max(0.25, Math.min(1.4, relSpeed / 16));
    const heavy = isHeavyVehicle(normalizeAudioVehicleType(otherVehicleType));

    if (heavy) {
      // Heavy Chassis Impact (Trophy Truck / Expedition Van): 95 -> 28 Hz thud + 200-750 Hz crunch + 280/510 Hz steel ring
      const thud = this.ctx.createOscillator();
      const thudG = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(95, now);
      thud.frequency.exponentialRampToValueAtTime(28, now + 0.24);
      thudG.gain.setValueAtTime(Math.min(0.55, 0.32 * intensity), now);
      thudG.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      thud.connect(thudG);
      thudG.connect(this.compressor);
      thud.start(now);
      thud.stop(now + 0.3);

      const crunch = this.ctx.createBufferSource();
      crunch.buffer = this.whiteNoiseBuffer;
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.frequency.setValueAtTime(520, now);
      cf.frequency.exponentialRampToValueAtTime(240, now + 0.22);
      cf.Q.value = 1.2;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(Math.min(0.45, 0.28 * intensity), now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      crunch.connect(cf);
      cf.connect(cg);
      cg.connect(this.compressor);
      crunch.start(now);
      crunch.stop(now + 0.28);

      for (const freq of [280, 510]) {
        const ring = this.ctx.createOscillator();
        const rg = this.ctx.createGain();
        ring.type = 'triangle';
        ring.frequency.setValueAtTime(freq, now);
        ring.frequency.exponentialRampToValueAtTime(freq * 0.94, now + 0.22);
        rg.gain.setValueAtTime(0.11 * intensity, now);
        rg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        ring.connect(rg);
        rg.connect(this.compressor);
        ring.start(now);
        ring.stop(now + 0.26);
      }
    } else {
      // Light Chassis / Bike Impact (Buggy / Dirt Bike): tubular clang partials 420/790/1250 Hz over 0.18s + crisp pop
      for (const freq of [420, 790, 1250]) {
        const ring = this.ctx.createOscillator();
        const rg = this.ctx.createGain();
        ring.type = 'triangle';
        ring.frequency.setValueAtTime(freq, now);
        ring.frequency.exponentialRampToValueAtTime(freq * 0.93, now + 0.17);
        rg.gain.setValueAtTime(0.085 * intensity, now);
        rg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        ring.connect(rg);
        rg.connect(this.compressor);
        ring.start(now);
        ring.stop(now + 0.2);
      }

      const pop = this.ctx.createBufferSource();
      pop.buffer = this.whiteNoiseBuffer;
      const pf = this.ctx.createBiquadFilter();
      pf.type = 'highpass';
      pf.frequency.value = 1100;
      const pg = this.ctx.createGain();
      pg.gain.setValueAtTime(Math.min(0.32, 0.18 * intensity), now);
      pg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      pop.connect(pf);
      pf.connect(pg);
      pg.connect(this.compressor);
      pop.start(now);
      pop.stop(now + 0.1);
    }
  }

  public playGuardrailImpact(
    material: GuardrailMaterial = zoneToGuardrailMaterial(this.activeZone),
    intensity = 0.8
  ): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const amt = Math.max(0.25, Math.min(1.4, intensity));

    if (material === 'steel') {
      // Mountain Pass Steel Guardrail: metallic clang partials 320, 580, 940 Hz decaying 0.25s + low thud
      for (const freq of [320, 580, 940]) {
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq + (Math.random() - 0.5) * 14, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.95, now + 0.24);
        g.gain.setValueAtTime(0.11 * amt, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
        osc.connect(g);
        g.connect(this.compressor);
        osc.start(now);
        osc.stop(now + 0.27);
      }
      const thud = this.ctx.createOscillator();
      const tg = this.ctx.createGain();
      thud.type = 'sine';
      thud.frequency.setValueAtTime(102, now);
      thud.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      tg.gain.setValueAtTime(0.28 * amt, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      thud.connect(tg);
      tg.connect(this.compressor);
      thud.start(now);
      thud.stop(now + 0.2);
    } else {
      // Endless Race Wooden Guardrail: hollow dry knock (140–240 Hz) + sharp splinter snap
      const knock = this.ctx.createBufferSource();
      knock.buffer = this.whiteNoiseBuffer;
      const kf = this.ctx.createBiquadFilter();
      kf.type = 'bandpass';
      kf.frequency.setValueAtTime(155 + Math.random() * 80, now);
      kf.Q.value = 3.8;
      const kg = this.ctx.createGain();
      kg.gain.setValueAtTime(0.42 * amt, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      knock.connect(kf);
      kf.connect(kg);
      kg.connect(this.compressor);
      knock.start(now);
      knock.stop(now + 0.15);

      const crack = this.ctx.createBufferSource();
      crack.buffer = this.whiteNoiseBuffer;
      const cf = this.ctx.createBiquadFilter();
      cf.type = 'bandpass';
      cf.frequency.value = 1650 + Math.random() * 600;
      cf.Q.value = 2.0;
      const cg = this.ctx.createGain();
      cg.gain.setValueAtTime(0.24 * amt, now);
      cg.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      crack.connect(cf);
      cf.connect(cg);
      cg.connect(this.compressor);
      crack.start(now);
      crack.stop(now + 0.065);
    }
  }

  public playBackfire(intensity = 1): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.44, 0.19 + intensity * 0.15);

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(800 + Math.random() * 480, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + 0.12);
    filter.Q.value = 1.5;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.15);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140 + Math.random() * 35, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);
    og.gain.setValueAtTime(vol * 0.85, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(og);
    og.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playPickup(): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.14);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  public playHeal(): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    for (let i = 0; i < notes.length; i++) {
      const start = now + i * 0.065;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.compressor);
      osc.start(start);
      osc.stop(start + 0.24);
    }
  }

  private playNitroIgnition(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastNitroIgniteMs < 140) return;
    this.lastNitroIgniteMs = nowMs;

    const now = this.ctx.currentTime;
    // Crisp pressurized gas release *psshhh* transient (high-pass 2500 -> 6000 Hz over 0.15s)
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2500, now);
    hp.frequency.exponentialRampToValueAtTime(6000, now + 0.15);
    hp.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.005, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.17);
  }

  private playExhaustPop(intensity = 0.7, crisp = false, delaySec = 0): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const start = this.ctx.currentTime + delaySec;
    const vol = Math.min(0.34, 0.11 + intensity * 0.16);

    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime((crisp ? 1150 : 620) + Math.random() * 520, start);
    bp.frequency.exponentialRampToValueAtTime(210, start + 0.08);
    bp.Q.value = crisp ? 1.8 : 1.3;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol, start);
    ng.gain.exponentialRampToValueAtTime(0.001, start + 0.095);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.compressor);
    src.start(start);
    src.stop(start + 0.105);

    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(160 + Math.random() * 45, start);
    thump.frequency.exponentialRampToValueAtTime(48, start + 0.075);
    tg.gain.setValueAtTime(vol * 0.72, start);
    tg.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
    thump.connect(tg);
    tg.connect(this.compressor);
    thump.start(start);
    thump.stop(start + 0.09);
  }

  public playBoost(): void {
    this.playNitroIgnition();
  }

  public playJump(): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;

    // Subtle pneumatic suspension decompression whoosh
    if (this.pinkBrownBuffer) {
      const air = this.ctx.createBufferSource();
      air.buffer = this.pinkBrownBuffer;
      const af = this.ctx.createBiquadFilter();
      af.type = 'bandpass';
      af.frequency.setValueAtTime(380, now);
      af.frequency.exponentialRampToValueAtTime(1250, now + 0.16);
      af.Q.value = 1.7;
      const ag = this.ctx.createGain();
      ag.gain.setValueAtTime(0.005, now);
      ag.gain.linearRampToValueAtTime(0.22, now + 0.03);
      ag.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      air.connect(af);
      af.connect(ag);
      ag.connect(this.compressor);
      air.start(now);
      air.stop(now + 0.24);
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(105, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.15);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playLand(intensity = 1): void {
    if (!this.ctx || !this.compressor || !this.pinkBrownBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.52, 0.2 + intensity * 0.22);

    // Heavy low-end suspension thud (115 Hz -> 32 Hz pitch drop over 0.16s)
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.16);
    og.gain.setValueAtTime(vol, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(og);
    og.connect(this.compressor);
    osc.start(now);
    osc.stop(now + 0.22);

    // Surface-matched chassis thump / tire compression burst
    const surface = zoneToSurface(this.activeZone);
    const src = this.ctx.createBufferSource();
    src.buffer = surface === 'sand' && this.sandGravelBuffer ? this.sandGravelBuffer : this.pinkBrownBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = surface === 'sand' ? 460 : 320;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.72, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.2);
  }

  public playNearMiss(): void {
    if (!this.ctx || !this.compressor || !this.pinkBrownBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.pinkBrownBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.22);
    filter.Q.value = 2.4;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.26);
  }

  public playCrash(heavy = true): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(heavy ? 1100 : 650, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + (heavy ? 0.38 : 0.16));
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(heavy ? 0.48 : 0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.4 : 0.18));
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.42);

    if (heavy) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(95, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.32);
      og.gain.setValueAtTime(0.3, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(og);
      og.connect(this.compressor);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  public playScrape(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850 + Math.random() * 750, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.08);
    filter.Q.value = 2.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.12);
  }

  public playBikePassBy(intensity = 0.65, pan = 0): void {
    if (!this.ctx || !this.compressor || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = 0.72;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    const startFreq = 195 + Math.random() * 28;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.64, now + dur);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(720, now);
    filter.frequency.exponentialRampToValueAtTime(240, now + dur);
    filter.Q.value = 1.8;

    const gain = this.ctx.createGain();
    const peak = Math.max(0.02, Math.min(0.11, intensity * 0.085));
    gain.gain.setValueAtTime(0.0005, now);
    gain.gain.linearRampToValueAtTime(peak, now + dur * 0.28);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + dur);

    osc.connect(filter);
    filter.connect(gain);

    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.9, Math.min(0.9, pan)), now);
      panner.pan.linearRampToValueAtTime(Math.max(-0.9, Math.min(0.9, pan * 0.4)), now + dur);
      gain.connect(panner);
      panner.connect(this.compressor);
    } else {
      gain.connect(this.compressor);
    }

    if (this.pinkBrownBuffer) {
      const wind = this.ctx.createBufferSource();
      wind.buffer = this.pinkBrownBuffer;
      const wFilter = this.ctx.createBiquadFilter();
      wFilter.type = 'bandpass';
      wFilter.frequency.setValueAtTime(920, now);
      wFilter.frequency.exponentialRampToValueAtTime(380, now + dur);
      wFilter.Q.value = 1.1;
      const wGain = this.ctx.createGain();
      wGain.gain.setValueAtTime(0.0005, now);
      wGain.gain.linearRampToValueAtTime(peak * 0.55, now + dur * 0.26);
      wGain.gain.exponentialRampToValueAtTime(0.0005, now + dur);
      wind.connect(wFilter);
      wFilter.connect(wGain);
      wGain.connect(this.compressor);
      wind.start(now);
      wind.stop(now + dur + 0.03);
    }

    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private playTurboBov(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastBovMs < 420) return;
    this.lastBovMs = nowMs;

    const now = this.ctx.currentTime;
    // Noticeable turbo blow-off / wastegate chirp for Dune Buggy on throttle lift
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.14);
    bp.Q.value = 4.5;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.004, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.17);
  }

  public playUiHover(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    if (this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiHoverMs < 45) return;
    this.lastUiHoverMs = nowMs;

    const now = this.ctx.currentTime;
    // Subtle 18 ms filtered mechanical micro-tick around 1800 Hz
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1800, now);
    bp.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.022);
  }

  public playUiClick(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiClickMs < 75) return;
    this.lastUiClickMs = nowMs;

    const now = this.ctx.currentTime;
    // Tactile 25 ms mechanical switch click (160 Hz low-mid thump + 2400 Hz high transient)
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(160, now);
    thump.frequency.exponentialRampToValueAtTime(95, now + 0.025);
    tg.gain.setValueAtTime(0.22, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.026);
    thump.connect(tg);
    tg.connect(this.compressor);
    thump.start(now);
    thump.stop(now + 0.03);

    const tick = this.ctx.createBufferSource();
    tick.buffer = this.whiteNoiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2400, now);
    hp.Q.value = 2.6;
    const hg = this.ctx.createGain();
    hg.gain.setValueAtTime(0.16, now);
    hg.gain.exponentialRampToValueAtTime(0.001, now + 0.016);
    tick.connect(hp);
    hp.connect(hg);
    hg.connect(this.compressor);
    tick.start(now);
    tick.stop(now + 0.02);
  }

  public playUiConfirm(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiClickMs < 75) return;
    this.lastUiClickMs = nowMs;

    const now = this.ctx.currentTime;
    // Deeper mechanical latch / ignition confirmation click
    const latch = this.ctx.createOscillator();
    const lg = this.ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(132, now);
    latch.frequency.exponentialRampToValueAtTime(58, now + 0.055);
    lg.gain.setValueAtTime(0.32, now);
    lg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    latch.connect(lg);
    lg.connect(this.compressor);
    latch.start(now);
    latch.stop(now + 0.065);

    const snap = this.ctx.createBufferSource();
    snap.buffer = this.whiteNoiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2650, now);
    bp.frequency.exponentialRampToValueAtTime(1100, now + 0.032);
    bp.Q.value = 2.2;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.22, now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.034);
    snap.connect(bp);
    bp.connect(sg);
    sg.connect(this.compressor);
    snap.start(now);
    snap.stop(now + 0.038);
  }

  public playClick(): void {
    this.playUiClick();
  }

  public playBridgeRattle(): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(220 + Math.random() * 80, now);
    filter.frequency.linearRampToValueAtTime(140, now + 0.09);
    filter.Q.value = 4.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    src.start(now);
    src.stop(now + 0.11);
  }

  /**
   * Punchy layered water entry splash (low displacement thump 90-180 Hz + frothy broadband
   * surge 400-2800 Hz + bubbling droplet resonance) scaled by vehicle entry speed.
   */
  public playWaterEntrySplash(entrySpeedMps = 18, depth = 0.4): void {
    if (!this.ctx || !this.compressor || !this.whiteNoiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const spdNorm = Math.max(0.28, Math.min(1.4, entrySpeedMps / 24));
    const depNorm = Math.max(0.55, Math.min(1.25, depth / 0.5));
    const amt = Math.min(1.45, spdNorm * depNorm);

    // 1. Displacement thump (90-180 Hz)
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(145 + spdNorm * 35, now);
    thump.frequency.exponentialRampToValueAtTime(72, now + 0.19);
    tg.gain.setValueAtTime(Math.min(0.42, 0.24 * amt), now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    thump.connect(tg);
    tg.connect(this.compressor);
    thump.start(now);
    thump.stop(now + 0.24);

    // 2. Frothy broadband surge (400-2800 Hz)
    const surge = this.ctx.createBufferSource();
    surge.buffer = this.whiteNoiseBuffer;
    const sbp = this.ctx.createBiquadFilter();
    sbp.type = 'bandpass';
    sbp.frequency.setValueAtTime(2200 + spdNorm * 600, now);
    sbp.frequency.exponentialRampToValueAtTime(480, now + 0.42);
    sbp.Q.value = 0.85;
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(0.008, now);
    sg.gain.linearRampToValueAtTime(Math.min(0.36, 0.22 * amt), now + 0.03);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    surge.connect(sbp);
    sbp.connect(sg);
    sg.connect(this.compressor);
    surge.start(now);
    surge.stop(now + 0.48);

    // 3. Bubbling droplet resonance pops
    for (let i = 0; i < 3; i++) {
      const start = now + 0.055 + i * 0.052 + Math.random() * 0.02;
      const bOsc = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      const fStart = 520 + Math.random() * 480;
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(fStart, start);
      bOsc.frequency.exponentialRampToValueAtTime(fStart * 1.65, start + 0.045);
      bGain.gain.setValueAtTime(0.045 * Math.min(1, amt), start);
      bGain.gain.exponentialRampToValueAtTime(0.001, start + 0.055);
      bOsc.connect(bGain);
      bGain.connect(this.compressor);
      bOsc.start(start);
      bOsc.stop(start + 0.06);
    }
  }

  public playWaterSplash(intensity = 1): void {
    this.playWaterEntrySplash(intensity * 18, 0.42);
  }

  public dispose(): void {
    this.silenceAllLoopsImmediate();
    if (this.playerVoice) this.disposeVoice(this.playerVoice);
    for (const rv of this.rivalVoices) this.disposeVoice(rv);
    if (this.cutsceneHeroVoice) this.disposeVoice(this.cutsceneHeroVoice);
    for (const cv of this.cutsceneJumperVoices) this.disposeVoice(cv);
    for (const src of this.loopingSources) {
      try {
        src.stop();
      } catch {
        // ignore stop errors
      }
    }
    this.loopingSources = [];
    this.rivalVoices = [];
    this.cutsceneJumperVoices = [];
    this.cutsceneHeroVoice = null;
    this.playerVoice = null;
    try {
      void this.ctx?.close();
    } catch {
      // ignore close errors
    }
    this.ctx = null;
  }
}

const RCUT_PREFS_KEY = 'rc_rcut_prefs_v1';

interface StoredRcutPrefs {
  volume?: number;
  djStyle?: DjStyle;
}

function loadStoredRcutPrefs(): StoredRcutPrefs {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(RCUT_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredRcutPrefs;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredRcutPrefs(prefs: StoredRcutPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RCUT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

type RadioListener = (snapshot: RadioStateSnapshot) => void;

/**
 * GTA-style RC User Tracks (RCUT) Car Radio controller.
 *  - Case A (User MP3s loaded): continuous sequential 1 -> 2 -> 3 -> 1 loop with
 *    FM static + chatter segment (or full chatter) / AI DJ banter every 2–4 songs.
 *  - Case B (No user MP3s): FM static + chatter + AI DJ line, then 5–6 min silent
 *    standby while keeping Radio ON, looping automatically. Zero synth music filler.
 */
export class RcutRadioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private activeStaticSource: AudioBufferSourceNode | null = null;
  private activeStaticGain: GainNode | null = null;
  private activeCarrierOsc: OscillatorNode | null = null;
  private activeDjBedSource: AudioBufferSourceNode | null = null;
  private activeDjBedGain: GainNode | null = null;

  private trackAudio: HTMLAudioElement | null = null;
  private chatterAudio: HTMLAudioElement | null = null;
  private chatterDurationSec = 0;
  private chatterAvailable = false;
  private chatterProbed = false;

  private tracks: RadioTrack[] = [];
  private failedTrackIds = new Set<string>();
  private currentIndex = 0;
  private songsSinceBreak = 0;
  private nextBreakTarget = 3;
  private djLineCursor: Record<DjStyle, number> = {
    outlaw: 0,
    'hype-fm': 0,
    'chill-cruise': 0,
  };

  private enabled = false;
  private phase: RadioPhase = 'off';
  private statusLabel = 'Radio Off';
  private volume = 0.72;
  private djStyle: DjStyle = 'outlaw';
  private muted = false;
  private standbyRemainingSec = 0;
  private scanFolderLabel = 'Local MP3s (RCUT)';
  private lastError: string | null = null;
  private platformScanned = false;

  private runToken = 0;
  private staticTimer: number | null = null;
  private segmentTimer: number | null = null;
  private djFallbackTimer: number | null = null;
  private standbyTimer: number | null = null;
  private standbyTickTimer: number | null = null;

  private listeners = new Set<RadioListener>();

  constructor() {
    const prefs = loadStoredRcutPrefs();
    if (typeof prefs.volume === 'number' && Number.isFinite(prefs.volume)) {
      this.volume = Math.max(0, Math.min(1, prefs.volume));
    }
    if (
      prefs.djStyle === 'outlaw' ||
      prefs.djStyle === 'hype-fm' ||
      prefs.djStyle === 'chill-cruise'
    ) {
      this.djStyle = prefs.djStyle;
    }
    this.nextBreakTarget = this.rollNextBreakTarget();
    if (typeof window !== 'undefined') {
      this.scanFolderLabel = detectRcutFolderLabel();
    }
  }

  private rollNextBreakTarget(): number {
    return 2 + Math.floor(Math.random() * 3); // 2, 3, or 4 songs
  }

  private effectiveVolume(): number {
    return this.muted ? 0 : this.volume;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
      // 2.2s pink/white hybrid FM radio hiss buffer
      const len = Math.floor(this.ctx.sampleRate * 2.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.14 * white) / 1.14;
        data[i] = Math.max(-1, Math.min(1, last * 1.4 + white * 0.52));
      }
      this.noiseBuffer = buf;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private ensureTrackAudio(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.trackAudio) {
      const audio = new Audio();
      audio.preload = 'auto';
      audio.addEventListener('ended', () => {
        if (!this.enabled || this.phase !== 'track') return;
        this.handleTrackEnded();
      });
      audio.addEventListener('error', () => {
        if (!this.enabled || this.phase !== 'track') return;
        this.handleTrackError();
      });
      this.trackAudio = audio;
    }
    return this.trackAudio;
  }

  private ensurePreload(): void {
    if (this.chatterProbed) return;
    this.chatterProbed = true;
    this.chatterAudio = probeAndPreloadRadioChatter(
      (audio, durationSec) => {
        this.chatterAudio = audio;
        this.chatterDurationSec = durationSec;
        this.chatterAvailable = true;
        this.emit();
      },
      () => {
        this.chatterAvailable = false;
        this.chatterDurationSec = 0;
        this.emit();
      }
    );
  }

  public initPlatformScan(): void {
    this.ensurePreload();
    if (this.platformScanned || typeof window === 'undefined') return;
    this.platformScanned = true;
    this.scanFolderLabel = detectRcutFolderLabel();
    void scanPlatformRcutTracks().then((found) => {
      if (found.length === 0) return;
      const existingIds = new Set(this.tracks.map((t) => t.id));
      const added = found.filter((t) => !existingIds.has(t.id));
      if (added.length === 0) return;
      this.tracks = [...this.tracks, ...added];
      this.emit();
    });
  }

  public getSnapshot(): RadioStateSnapshot {
    return {
      enabled: this.enabled,
      phase: this.phase,
      statusLabel: this.statusLabel,
      tracks: this.tracks,
      currentIndex: this.currentIndex,
      volume: this.volume,
      djStyle: this.djStyle,
      chatterAvailable: this.chatterAvailable,
      standbyRemainingSec: this.standbyRemainingSec,
      muted: this.muted,
      scanFolderLabel: this.scanFolderLabel,
      lastError: this.lastError,
    };
  }

  public subscribe(listener: RadioListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  public setMasterMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    this.applyVolumeLive();
    this.emit();
  }

  public setVolume(next: number): void {
    const clamped = Math.max(0, Math.min(1, next));
    this.volume = clamped;
    saveStoredRcutPrefs({ volume: this.volume, djStyle: this.djStyle });
    this.applyVolumeLive();
    this.emit();
  }

  public setDjStyle(style: DjStyle): void {
    if (this.djStyle === style) return;
    this.djStyle = style;
    saveStoredRcutPrefs({ volume: this.volume, djStyle: this.djStyle });
    if (this.enabled && this.phase === 'dj') {
      this.statusLabel = getDjProfile(style).stationName;
    }
    this.emit();
  }

  private applyVolumeLive(): void {
    const vol = this.effectiveVolume();
    if (this.trackAudio) this.trackAudio.volume = vol;
    if (this.chatterAudio) this.chatterAudio.volume = vol * 0.92;
    if (this.activeStaticGain && this.ctx) {
      this.activeStaticGain.gain.setTargetAtTime(vol * 0.24, this.ctx.currentTime, 0.04);
    }
    if (this.activeDjBedGain && this.ctx) {
      this.activeDjBedGain.gain.setTargetAtTime(vol * 0.045, this.ctx.currentTime, 0.04);
    }
  }

  public toggle(): void {
    if (this.enabled) {
      this.turnOff();
    } else {
      this.turnOn();
    }
  }

  public turnOn(): void {
    this.ensureAudioContext();
    this.ensurePreload();
    this.initPlatformScan();
    this.stopAllAudioAndTimers();
    this.enabled = true;
    this.lastError = null;
    this.songsSinceBreak = 0;
    this.nextBreakTarget = this.rollNextBreakTarget();
    const token = ++this.runToken;

    if (this.tracks.length > 0) {
      // Case A: User MP3s loaded — FM tuning sweep then sequential 1 -> 2 -> 3 loop
      this.playFmStaticSweep(0.65, token, () => {
        if (!this.isTokenActive(token)) return;
        this.playTrackAtIndex(this.currentIndex, token);
      });
    } else {
      // Case B: No user MP3s — FM static + chatter + AI DJ, then 5–6 min silent standby
      this.startCaseBBroadcastCycle(token);
    }
  }

  public turnOff(): void {
    this.runToken++;
    this.enabled = false;
    this.stopAllAudioAndTimers();
    this.phase = 'off';
    this.statusLabel = 'Radio Off';
    this.standbyRemainingSec = 0;
    this.emit();
  }

  public next(): void {
    if (!this.enabled) {
      this.turnOn();
      return;
    }
    this.ensureAudioContext();
    const token = ++this.runToken;
    this.stopAllAudioAndTimers();

    if (this.tracks.length > 0) {
      this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
      this.songsSinceBreak = 0;
      this.playFmStaticSweep(0.32, token, () => {
        if (!this.isTokenActive(token)) return;
        this.playTrackAtIndex(this.currentIndex, token);
      });
    } else {
      this.startCaseBBroadcastCycle(token);
    }
  }

  public prev(): void {
    if (!this.enabled) {
      this.turnOn();
      return;
    }
    this.ensureAudioContext();
    const token = ++this.runToken;
    this.stopAllAudioAndTimers();

    if (this.tracks.length > 0) {
      this.currentIndex = (this.currentIndex - 1 + this.tracks.length) % this.tracks.length;
      this.songsSinceBreak = 0;
      this.playFmStaticSweep(0.32, token, () => {
        if (!this.isTokenActive(token)) return;
        this.playTrackAtIndex(this.currentIndex, token);
      });
    } else {
      this.startCaseBBroadcastCycle(token);
    }
  }

  public loadPickerFiles(fileList: FileList | File[]): number {
    const picked = filesToRadioTracks(fileList);
    if (picked.length === 0) {
      this.lastError = 'No .mp3 files found';
      this.emit();
      return 0;
    }

    // Merge uniquely by name + size, preserving sequential pick order
    const existingIds = new Set(this.tracks.map((t) => t.id));
    const newlyAdded: RadioTrack[] = [];
    for (const track of picked) {
      if (existingIds.has(track.id)) {
        revokeRadioTrackUrls([track]);
        continue;
      }
      existingIds.add(track.id);
      newlyAdded.push(track);
    }

    if (newlyAdded.length === 0) {
      this.lastError = null;
      this.emit();
      return 0;
    }

    const wasEmpty = this.tracks.length === 0;
    this.tracks = [...this.tracks, ...newlyAdded];
    this.failedTrackIds.clear();
    this.lastError = null;

    if (this.enabled && (wasEmpty || this.phase === 'standby')) {
      // Switch cleanly from Case B standby straight into sequential Track 1 -> 2 -> 3 loop
      this.currentIndex = wasEmpty ? 0 : this.currentIndex % this.tracks.length;
      this.songsSinceBreak = 0;
      this.nextBreakTarget = this.rollNextBreakTarget();
      const token = ++this.runToken;
      this.stopAllAudioAndTimers();
      this.playFmStaticSweep(0.55, token, () => {
        if (!this.isTokenActive(token)) return;
        this.playTrackAtIndex(this.currentIndex, token);
      });
    } else {
      this.emit();
    }

    return newlyAdded.length;
  }

  public clearTracks(): void {
    const old = this.tracks;
    this.tracks = [];
    this.failedTrackIds.clear();
    this.currentIndex = 0;
    this.songsSinceBreak = 0;
    revokeRadioTrackUrls(old);
    if (this.enabled) {
      const token = ++this.runToken;
      this.stopAllAudioAndTimers();
      this.startCaseBBroadcastCycle(token);
    } else {
      this.emit();
    }
  }

  private isTokenActive(token: number): boolean {
    return this.enabled && this.runToken === token;
  }

  private clearTimers(): void {
    if (this.staticTimer !== null) {
      window.clearTimeout(this.staticTimer);
      this.staticTimer = null;
    }
    if (this.segmentTimer !== null) {
      window.clearTimeout(this.segmentTimer);
      this.segmentTimer = null;
    }
    if (this.djFallbackTimer !== null) {
      window.clearTimeout(this.djFallbackTimer);
      this.djFallbackTimer = null;
    }
    if (this.standbyTimer !== null) {
      window.clearTimeout(this.standbyTimer);
      this.standbyTimer = null;
    }
    if (this.standbyTickTimer !== null) {
      window.clearInterval(this.standbyTickTimer);
      this.standbyTickTimer = null;
    }
  }

  private stopWebAudioFx(): void {
    try {
      this.activeStaticSource?.stop();
    } catch {
      // ignore
    }
    try {
      this.activeCarrierOsc?.stop();
    } catch {
      // ignore
    }
    try {
      this.activeDjBedSource?.stop();
    } catch {
      // ignore
    }
    this.activeStaticSource = null;
    this.activeStaticGain = null;
    this.activeCarrierOsc = null;
    this.activeDjBedSource = null;
    this.activeDjBedGain = null;
  }

  private stopAllAudioAndTimers(): void {
    this.clearTimers();
    this.stopWebAudioFx();
    this.standbyRemainingSec = 0;
    if (this.trackAudio) {
      try {
        this.trackAudio.pause();
      } catch {
        // ignore
      }
    }
    if (this.chatterAudio) {
      try {
        this.chatterAudio.pause();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  private playFmStaticSweep(durationSec: number, token: number, onDone: () => void): void {
    if (!this.isTokenActive(token)) return;
    this.phase = 'tuning';
    this.statusLabel = 'FM Tuning Static...';
    this.emit();

    const ctx = this.ensureAudioContext();
    const vol = this.effectiveVolume();

    if (ctx && this.noiseBuffer && vol > 0.001) {
      try {
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        src.loop = true;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(620, now);
        bp.frequency.exponentialRampToValueAtTime(2400, now + durationSec * 0.48);
        bp.frequency.exponentialRampToValueAtTime(1150, now + durationSec);
        bp.Q.value = 3.2;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(vol * 0.26, now + 0.05);
        gain.gain.setValueAtTime(vol * 0.22, now + Math.max(0.08, durationSec - 0.12));
        gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);

        src.connect(bp);
        bp.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
        src.stop(now + durationSec + 0.04);

        this.activeStaticSource = src;
        this.activeStaticGain = gain;

        // Subtle analog tuning whistle sweep
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1420, now);
        osc.frequency.exponentialRampToValueAtTime(680, now + durationSec * 0.72);
        const oscGain = ctx.createGain();
        oscGain.gain.setValueAtTime(0.001, now);
        oscGain.gain.linearRampToValueAtTime(vol * 0.025, now + 0.06);
        oscGain.gain.exponentialRampToValueAtTime(0.001, now + durationSec * 0.85);
        osc.connect(oscGain);
        oscGain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + durationSec + 0.04);
        this.activeCarrierOsc = osc;
      } catch {
        // Ignore audio scheduling errors
      }
    }

    this.staticTimer = window.setTimeout(() => {
      this.staticTimer = null;
      this.stopWebAudioFx();
      if (!this.isTokenActive(token)) return;
      onDone();
    }, Math.round(durationSec * 1000));
  }

  private startDjRadioBed(style: DjStyle): void {
    const ctx = this.ensureAudioContext();
    const vol = this.effectiveVolume();
    if (!ctx || !this.noiseBuffer || vol <= 0.001) return;
    try {
      const profile = getDjProfile(style);
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = profile.filterFreq;
      bp.Q.value = profile.filterQ;

      const gain = ctx.createGain();
      gain.gain.value = vol * 0.045;

      src.connect(bp);
      bp.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      this.activeDjBedSource = src;
      this.activeDjBedGain = gain;
    } catch {
      // ignore
    }
  }

  private playTrackAtIndex(index: number, token: number): void {
    if (!this.isTokenActive(token) || this.tracks.length === 0) return;
    const safeIdx = ((index % this.tracks.length) + this.tracks.length) % this.tracks.length;
    this.currentIndex = safeIdx;
    const track = this.tracks[safeIdx];
    const audio = this.ensureTrackAudio();
    if (!audio) {
      this.handleTrackError();
      return;
    }

    this.phase = 'track';
    this.statusLabel = `Track ${safeIdx + 1}/${this.tracks.length} · ${track.name}`;
    this.lastError = null;
    this.emit();

    try {
      if (audio.src !== track.url) {
        audio.src = track.url;
      } else {
        audio.currentTime = 0;
      }
      audio.volume = this.effectiveVolume();
      void audio.play().catch(() => {
        if (!this.isTokenActive(token) || this.phase !== 'track') return;
        this.handleTrackError();
      });
    } catch {
      this.handleTrackError();
    }
  }

  private handleTrackEnded(): void {
    const token = this.runToken;
    if (!this.isTokenActive(token)) return;
    if (this.tracks.length === 0) {
      this.startCaseBBroadcastCycle(token);
      return;
    }

    this.songsSinceBreak += 1;
    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;

    // Every 2–4 songs, insert FM static + chatter segment (or full chatter) / AI DJ banter
    if (this.songsSinceBreak >= this.nextBreakTarget) {
      this.songsSinceBreak = 0;
      this.nextBreakTarget = this.rollNextBreakTarget();
      this.playCaseARadioBreak(token);
    } else {
      this.playTrackAtIndex(this.currentIndex, token);
    }
  }

  private handleTrackError(): void {
    const token = this.runToken;
    if (!this.isTokenActive(token) || this.tracks.length === 0) return;
    const bad = this.tracks[this.currentIndex];
    if (bad) this.failedTrackIds.add(bad.id);
    if (this.failedTrackIds.size >= this.tracks.length) {
      this.lastError = 'Unable to play selected MP3 files';
      this.startCaseBBroadcastCycle(token);
      return;
    }
    this.currentIndex = (this.currentIndex + 1) % this.tracks.length;
    this.playTrackAtIndex(this.currentIndex, token);
  }

  private playCaseARadioBreak(token: number): void {
    this.playFmStaticSweep(0.65, token, () => {
      if (!this.isTokenActive(token)) return;
      const resumeNextTrack = () => {
        if (!this.isTokenActive(token)) return;
        this.playFmStaticSweep(0.35, token, () => {
          if (!this.isTokenActive(token)) return;
          this.playTrackAtIndex(this.currentIndex, token);
        });
      };

      if (this.chatterAvailable) {
        const roll = Math.random();
        if (roll < 0.2) {
          // Occasional full /audio/radio_chatter.mp3 talk-radio break
          this.playChatterSegment(true, token, resumeNextTrack);
        } else if (roll < 0.7) {
          // 20–35s random chatter segment
          this.playChatterSegment(false, token, resumeNextTrack);
        } else {
          // Short AI DJ banter line
          this.playDjLine(token, resumeNextTrack);
        }
      } else {
        this.playDjLine(token, resumeNextTrack);
      }
    });
  }

  private startCaseBBroadcastCycle(token: number): void {
    this.playFmStaticSweep(0.82, token, () => {
      if (!this.isTokenActive(token)) return;
      const afterBroadcast = () => {
        if (!this.isTokenActive(token)) return;
        this.enterStandbySilence(token);
      };

      if (this.chatterAvailable) {
        this.playChatterSegment(false, token, () => {
          if (!this.isTokenActive(token)) return;
          this.playDjLine(token, afterBroadcast);
        });
      } else {
        this.playDjLine(token, afterBroadcast);
      }
    });
  }

  private playChatterSegment(forceFull: boolean, token: number, onDone: () => void): void {
    if (!this.isTokenActive(token) || !this.chatterAudio || !this.chatterAvailable) {
      onDone();
      return;
    }

    const seg = forceFull
      ? { startSec: 0, lengthSec: this.chatterDurationSec, isFull: true }
      : pickChatterSegment(this.chatterDurationSec);

    this.phase = 'chatter';
    this.statusLabel = seg.isFull
      ? 'Talk Radio · Canyon Chatter'
      : 'FM Broadcast · Radio Chatter';
    this.emit();

    const audio = this.chatterAudio;
    let doneCalled = false;
    const finish = () => {
      if (doneCalled) return;
      doneCalled = true;
      audio.removeEventListener('ended', finish);
      audio.removeEventListener('error', finish);
      if (this.segmentTimer !== null) {
        window.clearTimeout(this.segmentTimer);
        this.segmentTimer = null;
      }
      try {
        audio.pause();
      } catch {
        // ignore
      }
      if (!this.isTokenActive(token)) return;
      onDone();
    };

    audio.addEventListener('ended', finish);
    audio.addEventListener('error', finish);

    try {
      audio.volume = this.effectiveVolume() * 0.92;
      if (Number.isFinite(seg.startSec) && seg.startSec >= 0) {
        audio.currentTime = seg.startSec;
      }
      void audio.play().catch(finish);
    } catch {
      finish();
      return;
    }

    if (!seg.isFull && seg.lengthSec > 0) {
      this.segmentTimer = window.setTimeout(finish, Math.round(seg.lengthSec * 1000));
    }
  }

  private pickNextDjLine(style: DjStyle): string {
    const profile = getDjProfile(style);
    const idx = this.djLineCursor[style] % profile.lines.length;
    this.djLineCursor[style] = (idx + 1) % profile.lines.length;
    return profile.lines[idx];
  }

  private pickSpeechVoice(style: DjStyle): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    try {
      const voices = window.speechSynthesis.getVoices();
      if (!voices || voices.length === 0) return null;
      const profile = getDjProfile(style);
      const enVoices = voices.filter((v) => /^en/i.test(v.lang));
      const pool = enVoices.length > 0 ? enVoices : voices;
      for (const hint of profile.voiceHints) {
        const match = pool.find((v) => v.name.toLowerCase().includes(hint));
        if (match) return match;
      }
      return pool[0];
    } catch {
      return null;
    }
  }

  private playDjLine(token: number, onDone: () => void): void {
    if (!this.isTokenActive(token)) return;
    const style = this.djStyle;
    const profile = getDjProfile(style);
    const line = this.pickNextDjLine(style);

    this.phase = 'dj';
    this.statusLabel = `${profile.stationName} · On Air`;
    this.emit();

    this.startDjRadioBed(style);

    let doneCalled = false;
    const finish = () => {
      if (doneCalled) return;
      doneCalled = true;
      if (this.djFallbackTimer !== null) {
        window.clearTimeout(this.djFallbackTimer);
        this.djFallbackTimer = null;
      }
      this.stopWebAudioFx();
      if (!this.isTokenActive(token)) return;
      onDone();
    };

    const synth =
      typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis
        : null;

    if (!synth || this.muted || this.volume <= 0.01) {
      // Graceful fallback timer when Speech Synthesis is unavailable or muted
      this.djFallbackTimer = window.setTimeout(finish, 2600);
      return;
    }

    try {
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(line);
      utter.rate = profile.rate;
      utter.pitch = profile.pitch;
      utter.volume = Math.max(0.05, Math.min(1, this.effectiveVolume()));
      const voice = this.pickSpeechVoice(style);
      if (voice) utter.voice = voice;
      utter.onend = finish;
      utter.onerror = finish;
      synth.speak(utter);
      // Safety ceiling so browsers that drop onend never stall the radio loop
      this.djFallbackTimer = window.setTimeout(finish, 12000);
    } catch {
      this.djFallbackTimer = window.setTimeout(finish, 2600);
    }
  }

  private enterStandbySilence(token: number): void {
    if (!this.isTokenActive(token)) return;
    // 5 to 6 minutes (300–360s) of radio silence while Radio stays ON
    const waitSec = 300 + Math.floor(Math.random() * 61);
    this.phase = 'standby';
    this.standbyRemainingSec = waitSec;
    this.statusLabel = `Standby · Next broadcast ${formatStandbyClock(waitSec)}`;
    this.emit();

    this.standbyTickTimer = window.setInterval(() => {
      if (!this.isTokenActive(token)) return;
      this.standbyRemainingSec = Math.max(0, this.standbyRemainingSec - 1);
      this.statusLabel = `Standby · Next broadcast ${formatStandbyClock(this.standbyRemainingSec)}`;
      this.emit();
    }, 1000);

    this.standbyTimer = window.setTimeout(() => {
      if (this.standbyTickTimer !== null) {
        window.clearInterval(this.standbyTickTimer);
        this.standbyTickTimer = null;
      }
      this.standbyTimer = null;
      if (!this.isTokenActive(token)) return;
      this.startCaseBBroadcastCycle(token);
    }, waitSec * 1000);
  }

  public getTrackTitleForDisplay(): string {
    return this.tracks[this.currentIndex]
      ? cleanTrackTitle(this.tracks[this.currentIndex].name)
      : '';
  }
}

export const rcutRadio = new RcutRadioEngine();

