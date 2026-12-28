/**
 * RC User Tracks (RCUT) platform bridge, MP3 folder scanner, DJ voice profiles,
 * and /audio/radio_chatter.mp3 preloader.
 *
 * Folder locations scanned automatically when available:
 *   - Electron (.exe):  Documents/Redline Canyon/RCUT
 *   - Capacitor (.apk): Music/Redline Canyon/RCUT
 *   - Browser preview:  Local <input type="file" accept=".mp3,audio/mpeg" multiple>
 */

export type DjStyle = 'outlaw' | 'hype-fm' | 'chill-cruise';

export type RadioPhase =
  | 'off'
  | 'tuning'
  | 'track'
  | 'chatter'
  | 'dj'
  | 'standby';

export interface RadioTrack {
  id: string;
  name: string;
  url: string;
  source: 'picker' | 'electron' | 'capacitor';
  isBlobUrl?: boolean;
  size?: number;
}

export interface RadioStateSnapshot {
  enabled: boolean;
  phase: RadioPhase;
  statusLabel: string;
  tracks: RadioTrack[];
  currentIndex: number;
  volume: number; // 0..1
  djStyle: DjStyle;
  chatterAvailable: boolean;
  standbyRemainingSec: number;
  muted: boolean;
  scanFolderLabel: string;
  lastError: string | null;
}

export interface DjVoiceProfile {
  id: DjStyle;
  label: string;
  stationName: string;
  rate: number;
  pitch: number;
  filterFreq: number;
  filterQ: number;
  voiceHints: string[];
  lines: string[];
}

export const RADIO_CHATTER_URL = './audio/radio_chatter.mp3';
export const ELECTRON_RCUT_FOLDER = 'Documents/Redline Canyon/RCUT';
export const CAPACITOR_RCUT_FOLDER = 'Music/Redline Canyon/RCUT';

export const DJ_STYLE_OPTIONS: ReadonlyArray<DjVoiceProfile> = [
  {
    id: 'outlaw',
    label: 'Outlaw',
    stationName: 'RCUT · Outlaw FM',
    rate: 0.94,
    pitch: 0.78,
    filterFreq: 1180,
    filterQ: 2.1,
    voiceHints: ['male', 'david', 'mark', 'daniel', 'alex', 'fred'],
    lines: [
      'Redline Canyon Radio—keep your eyes on the apex!',
      'Out on the grit where the canyon echoes back, stay heavy on that throttle.',
      'Dust on the visor, heat on the manifold—this is RCUT Outlaw Frequency.',
      'Guardrails don’t forgive out here, driver. Hold your line through the switchbacks.',
      'You’re locked onto Redline Canyon Radio. No brakes, no mercy, just horizon.',
      'Pass the canyon, climb the ridge—watch for blind turns inside the rock tunnel.',
    ],
  },
  {
    id: 'hype-fm',
    label: 'Hype FM',
    stationName: 'RCUT · Hype FM',
    rate: 1.12,
    pitch: 1.12,
    filterFreq: 1620,
    filterQ: 1.8,
    voiceHints: ['samantha', 'victoria', 'zira', 'google us english', 'karen'],
    lines: [
      'Redline Canyon Radio—keep your eyes on the apex!',
      'You’re tuned to Hype FM! Drop a gear, hit that apex, and own the road!',
      'Live from the canyon tower—your tires are screaming and we love every second!',
      'Big air, tight drifts, full send! Keep the dial locked right here on RCUT!',
      'Coming up next—more open road and zero speed limits in your rearview mirror!',
      'Shoutout to every rider carving the alpine curves tonight—stay loud out there!',
    ],
  },
  {
    id: 'chill-cruise',
    label: 'Chill Cruise',
    stationName: 'RCUT · Chill Cruise',
    rate: 0.89,
    pitch: 0.96,
    filterFreq: 960,
    filterQ: 1.4,
    voiceHints: ['moira', 'tessa', 'fiona', 'serena', 'google uk english female'],
    lines: [
      'Redline Canyon Radio—keep your eyes on the apex!',
      'Easy steering, steady miles. Take in the canyon light and enjoy the ride.',
      'You’re cruising on RCUT Chill. Smooth tarmac, mountain breeze, and clear skies ahead.',
      'Whether it’s sunlit red rock or snow through the pines, let the road unfold.',
      'Breathe out, hold the lane, and let the engine hum carry you down the pass.',
      'Late signal from the ridge—keep your lights bright and your cruise relaxed.',
    ],
  },
];

export function getDjProfile(style: DjStyle): DjVoiceProfile {
  return DJ_STYLE_OPTIONS.find((p) => p.id === style) ?? DJ_STYLE_OPTIONS[0];
}

export function cleanTrackTitle(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, '');
  const noExt = base.replace(/\.(mp3|mpeg)$/i, '');
  return noExt.replace(/[_]+/g, ' ').trim() || 'Untitled Track';
}

export function detectRcutFolderLabel(): string {
  if (typeof window === 'undefined') return 'Local MP3 Picker';
  const win = window as unknown as {
    process?: { versions?: { electron?: string } };
    electronAPI?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  };
  if (win.process?.versions?.electron || win.electronAPI) {
    return ELECTRON_RCUT_FOLDER;
  }
  if (
    win.Capacitor?.isNativePlatform?.() ||
    win.Capacitor?.getPlatform?.() === 'android' ||
    win.Capacitor?.getPlatform?.() === 'ios' ||
    window.location?.protocol === 'capacitor:'
  ) {
    return CAPACITOR_RCUT_FOLDER;
  }
  return 'Local MP3s (RCUT)';
}

function toFileUrl(filePath: string): string {
  if (/^(https?|file|blob|capacitor|content):/i.test(filePath)) return filePath;
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.startsWith('/') ? `file://${normalized}` : `file:///${normalized}`;
}

interface ElectronApiLike {
  scanRcutTracks?: () => Promise<Array<string | { name?: string; path?: string; url?: string; size?: number }>>;
  listRcutMp3s?: () => Promise<Array<string | { name?: string; path?: string; url?: string; size?: number }>>;
  readRcutFolder?: () => Promise<Array<string | { name?: string; path?: string; url?: string; size?: number }>>;
}

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  convertFileSrc?: (path: string) => string;
  Plugins?: {
    Filesystem?: {
      readdir?: (opts: { path: string; directory?: string }) => Promise<{ files?: Array<string | { name: string; uri?: string }> }>;
      getUri?: (opts: { path: string; directory?: string }) => Promise<{ uri?: string }>;
    };
  };
}

/**
 * Safely scans Electron `Documents/Redline Canyon/RCUT` or Capacitor `Music/Redline Canyon/RCUT`
 * for user `.mp3` files. Returns an empty list gracefully in browser preview mode.
 */
export async function scanPlatformRcutTracks(): Promise<RadioTrack[]> {
  if (typeof window === 'undefined') return [];
  const win = window as unknown as {
    electronAPI?: ElectronApiLike;
    Capacitor?: CapacitorLike;
    process?: { versions?: { electron?: string } };
    require?: (moduleName: string) => any;
  };

  // 1. Electron preload bridge (preferred safe path)
  const api = win.electronAPI;
  const bridgeFn = api?.scanRcutTracks ?? api?.listRcutMp3s ?? api?.readRcutFolder;
  if (typeof bridgeFn === 'function') {
    try {
      const entries = await bridgeFn.call(api);
      if (Array.isArray(entries)) {
        const tracks: RadioTrack[] = [];
        for (let i = 0; i < entries.length; i++) {
          const item = entries[i];
          if (typeof item === 'string') {
            if (!/\.mp3$/i.test(item)) continue;
            tracks.push({
              id: `electron:${item}`,
              name: cleanTrackTitle(item),
              url: toFileUrl(item),
              source: 'electron',
            });
          } else if (item && (item.url || item.path)) {
            const raw = item.url ?? item.path ?? '';
            const rawName = item.name ?? item.path ?? raw;
            if (!/\.mp3$/i.test(rawName) && !/\.mp3$/i.test(raw)) continue;
            tracks.push({
              id: `electron:${item.path ?? item.url ?? i}`,
              name: cleanTrackTitle(rawName),
              url: item.url ? item.url : toFileUrl(raw),
              source: 'electron',
              size: item.size,
            });
          }
        }
        return tracks.sort((a, b) => a.name.localeCompare(b.name));
      }
    } catch {
      // Ignore bridge error gracefully
    }
  }

  // 2. Electron nodeIntegration fallback (scans Documents/Redline Canyon/RCUT directly)
  if (win.process?.versions?.electron && typeof win.require === 'function') {
    try {
      const fs = win.require('fs');
      const path = win.require('path');
      const os = win.require('os');
      const rcutDir = path.join(os.homedir(), 'Documents', 'Redline Canyon', 'RCUT');
      if (fs?.existsSync?.(rcutDir)) {
        const names: string[] = fs.readdirSync(rcutDir);
        const mp3s = names
          .filter((n: string) => /\.mp3$/i.test(n))
          .sort((a: string, b: string) => a.localeCompare(b));
        return mp3s.map((fileName: string) => {
          const fullPath = path.join(rcutDir, fileName);
          let size: number | undefined;
          try {
            size = fs.statSync(fullPath)?.size;
          } catch {
            // ignore stat error
          }
          return {
            id: `electron:${fullPath}`,
            name: cleanTrackTitle(fileName),
            url: toFileUrl(fullPath),
            source: 'electron' as const,
            size,
          };
        });
      }
    } catch {
      // Ignore Node fs fallback errors
    }
  }

  // 3. Capacitor Android/iOS APK scan (Music/Redline Canyon/RCUT)
  const cap = win.Capacitor;
  const fsPlugin = cap?.Plugins?.Filesystem;
  if (fsPlugin && typeof fsPlugin.readdir === 'function') {
    const dirRel = 'Redline Canyon/RCUT';
    const candidateDirs = ['EXTERNAL_STORAGE', 'DOCUMENTS', 'DATA'];
    for (const directory of candidateDirs) {
      try {
        const readPath = directory === 'EXTERNAL_STORAGE' ? `Music/${dirRel}` : dirRel;
        const result = await fsPlugin.readdir({ path: readPath, directory });
        const files = result?.files ?? [];
        const tracks: RadioTrack[] = [];
        for (const f of files) {
          const name = typeof f === 'string' ? f : f?.name;
          if (!name || !/\.mp3$/i.test(name)) continue;
          let uri = typeof f === 'object' && f?.uri ? f.uri : '';
          if (!uri && typeof fsPlugin.getUri === 'function') {
            try {
              const uriRes = await fsPlugin.getUri({
                path: `${readPath}/${name}`,
                directory,
              });
              uri = uriRes?.uri ?? '';
            } catch {
              // ignore single file uri error
            }
          }
          if (!uri) continue;
          const playableUrl =
            typeof cap?.convertFileSrc === 'function' ? cap.convertFileSrc(uri) : uri;
          tracks.push({
            id: `cap:${directory}:${name}`,
            name: cleanTrackTitle(name),
            url: playableUrl,
            source: 'capacitor',
          });
        }
        if (tracks.length > 0) {
          return tracks.sort((a, b) => a.name.localeCompare(b.name));
        }
      } catch {
        // Folder may not exist or permissions not granted yet — try next candidate silently
      }
    }
  }

  return [];
}

/**
 * Converts user-selected `.mp3` File objects into playable RadioTrack items.
 */
export function filesToRadioTracks(fileList: FileList | File[]): RadioTrack[] {
  const files = Array.from(fileList);
  const out: RadioTrack[] = [];
  for (const file of files) {
    const isMp3 =
      /\.mp3$/i.test(file.name) ||
      file.type === 'audio/mpeg' ||
      file.type === 'audio/mp3';
    if (!isMp3) continue;
    const url = URL.createObjectURL(file);
    out.push({
      id: `picker:${file.name}:${file.size}:${file.lastModified}`,
      name: cleanTrackTitle(file.name),
      url,
      source: 'picker',
      isBlobUrl: true,
      size: file.size,
    });
  }
  return out;
}

/**
 * Revokes blob URLs created for picker tracks so reloading MP3s never leaks memory.
 */
export function revokeRadioTrackUrls(tracks: RadioTrack[]): void {
  for (const t of tracks) {
    if (t.isBlobUrl && t.url.startsWith('blob:')) {
      try {
        URL.revokeObjectURL(t.url);
      } catch {
        // ignore revoke errors
      }
    }
  }
}

/**
 * Probes and preloads `/audio/radio_chatter.mp3` gracefully without throwing or blocking
 * if the optional chatter file is absent in preview.
 */
export function probeAndPreloadRadioChatter(
  onReady: (audio: HTMLAudioElement, durationSec: number) => void,
  onUnavailable: () => void
): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    onUnavailable();
    return null;
  }

  const audio = new Audio();
  audio.preload = 'auto';
  audio.crossOrigin = 'anonymous';

  let settled = false;
  const finishReady = () => {
    if (settled) return;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0.5) return;
    settled = true;
    onReady(audio, audio.duration);
  };
  const finishMissing = () => {
    if (settled) return;
    settled = true;
    onUnavailable();
  };

  audio.addEventListener('loadedmetadata', finishReady);
  audio.addEventListener('canplaythrough', finishReady);
  audio.addEventListener('error', finishMissing);

  // On Electron file:// protocol, fetch HEAD can be blocked; load directly via <audio>
  if (window.location?.protocol === 'file:') {
    audio.src = RADIO_CHATTER_URL;
    audio.load();
    return audio;
  }

  // Confirm resource actually exists and is audio (Vite SPA fallback can return index.html 200)
  void fetch(RADIO_CHATTER_URL, { method: 'HEAD' })
    .then((res) => {
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || contentType.includes('text/html')) {
        finishMissing();
        return;
      }
      audio.src = RADIO_CHATTER_URL;
      audio.load();
    })
    .catch(() => {
      finishMissing();
    });

  return audio;
}

/**
 * Picks a random 20–35s segment inside a chatter track, or the full duration if shorter.
 */
export function pickChatterSegment(durationSec: number): {
  startSec: number;
  lengthSec: number;
  isFull: boolean;
} {
  const safeDur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  if (safeDur <= 35) {
    return { startSec: 0, lengthSec: safeDur, isFull: true };
  }
  const desiredLen = 20 + Math.random() * 15; // 20–35 seconds
  const maxStart = Math.max(0, safeDur - desiredLen - 0.5);
  const startSec = Math.random() * maxStart;
  return { startSec, lengthSec: desiredLen, isFull: false };
}

/**
 * Formats seconds remaining in Case B radio standby (e.g. "5:12").
 */
export function formatStandbyClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
