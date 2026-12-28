import Peer, { type DataConnection } from 'peerjs';
import * as THREE from 'three';
import type { BuggyModelTier, VehicleType } from './types';

export const CODE_CHARSET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_PREFIX = 'redline-canyon-';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_CHARSET[Math.floor(Math.random() * CODE_CHARSET.length)];
  }
  return code;
}

export function cleanRoomCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^23456789ABCDEFGHJKLMNPQRSTUVWXYZ]/g, '')
    .slice(0, 5);
}

export interface PlayerSyncData {
  id: string;
  username: string;
  modelTier: BuggyModelTier;
  vehicleType?: VehicleType;
  liveryId: string;
  customColor?: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steerAngle: number;
  bounce: number;
  groundClearance: number;
  isBoosting: boolean;
  isBraking: boolean;
}

export type MultiplayerRoomMode = 'endless' | 'free-roam' | 'mountain-pass';

export type NetworkMessage =
  | {
      type: 'join';
      id: string;
      username: string;
      modelTier: BuggyModelTier;
      vehicleType?: VehicleType;
      liveryId: string;
      customColor?: string;
    }
  | {
      type: 'welcome';
      hostData: PlayerSyncData;
      otherPlayers: PlayerSyncData[];
      gameMode?: MultiplayerRoomMode;
    }
  | {
      type: 'sync';
      player: PlayerSyncData;
    }
  | {
      type: 'leave';
      id: string;
    };

export interface MultiplayerInfo {
  isHost: boolean;
  roomCode: string;
  playerCount: number;
  gameMode?: MultiplayerRoomMode;
}

export interface JoinRoomResult {
  hostData: PlayerSyncData;
  otherPlayers: PlayerSyncData[];
  gameMode: MultiplayerRoomMode;
}

export function createNametagSprite(username: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 512, 128);

    // Pill background
    const x = 32,
      y = 18,
      w = 448,
      h = 92,
      r = 44;
    ctx.fillStyle = 'rgba(18, 12, 8, 0.88)';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();

    // Amber border
    ctx.strokeStyle = 'rgba(255, 224, 184, 0.75)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Subtle inner trim
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, w - 8, h - 8, r - 4);
    ctx.stroke();

    // Crisp text with drop shadow
    ctx.font = 'bold 44px "Chakra Petch", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.95)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = '#fef3c7';

    const displayName = username.length > 14 ? username.slice(0, 13) + '…' : username;
    ctx.fillText(displayName, 256, 64);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;

  const mat = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    toneMapped: false,
  });

  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.8, 1);
  sprite.renderOrder = 999;
  return sprite;
}

export interface MultiplayerManagerCallbacks {
  onRemotePlayerUpdate: (player: PlayerSyncData) => void;
  onRemotePlayerLeave: (id: string) => void;
  onPlayerCountChange: (count: number) => void;
  onError: (msg: string) => void;
}

export class MultiplayerManager {
  private peer: Peer | null = null;
  private isHost: boolean = false;
  private connections = new Map<string, DataConnection>();
  private clientConnection: DataConnection | null = null;
  private roomCode: string | null = null;
  private roomMode: MultiplayerRoomMode = 'endless';
  private localUsername = 'Player1';
  private callbacks: MultiplayerManagerCallbacks;
  private knownPlayers = new Map<string, PlayerSyncData>();
  private localTransformGetter: (() => PlayerSyncData) | null = null;
  private broadcastInterval: number | null = null;

  constructor(callbacks: MultiplayerManagerCallbacks) {
    this.callbacks = callbacks;
  }

  public setLocalTransformGetter(getter: () => PlayerSyncData): void {
    this.localTransformGetter = getter;
  }

  public getKnownPlayers(): PlayerSyncData[] {
    return Array.from(this.knownPlayers.values());
  }

  public getRoomMode(): MultiplayerRoomMode {
    return this.roomMode;
  }

  public getInfo(): MultiplayerInfo | null {
    if (!this.roomCode) return null;
    return {
      isHost: this.isHost,
      roomCode: this.roomCode,
      playerCount: this.knownPlayers.size + 1, // include self
      gameMode: this.roomMode,
    };
  }

  public createRoom(username: string, mode: MultiplayerRoomMode = 'endless'): Promise<string> {
    this.leave();
    this.localUsername = username.trim() || 'Player1';
    this.isHost = true;
    this.roomMode = mode;
    const code = generateRoomCode();
    this.roomCode = code;

    return new Promise((resolve, reject) => {
      try {
        const peerId = `${ROOM_PREFIX}${code}`;
        const peer = new Peer(peerId);
        this.peer = peer;

        let resolved = false;

        peer.on('open', (id) => {
          resolved = true;
          this.startBroadcasting();
          this.callbacks.onPlayerCountChange(1);
          resolve(code);
        });

        peer.on('connection', (conn) => {
          this.handleHostIncomingConnection(conn);
        });

        peer.on('error', (err: any) => {
          const msg =
            err.type === 'unavailable-id'
              ? 'Room code was already in use. Please try creating again.'
              : `Connection error: ${err.message || err.type || 'Unknown error'}`;
          this.callbacks.onError(msg);
          if (!resolved) {
            reject(new Error(msg));
          }
        });
      } catch (err: any) {
        reject(err);
      }
    });
  }

  public joinRoom(
    username: string,
    rawCode: string,
    modelTier: BuggyModelTier,
    liveryId: string,
    customColor?: string,
    vehicleType: VehicleType = 'buggy'
  ): Promise<JoinRoomResult> {
    this.leave();
    this.localUsername = username.trim() || 'Player1';
    this.isHost = false;
    const code = cleanRoomCode(rawCode);
    if (code.length !== 5) {
      return Promise.reject(new Error('Room code must be 5 characters.'));
    }
    this.roomCode = code;

    return new Promise((resolve, reject) => {
      try {
        const peer = new Peer();
        this.peer = peer;
        let resolved = false;

        const timeoutId = window.setTimeout(() => {
          if (!resolved) {
            resolved = true;
            this.leave();
            reject(new Error('Connection timed out. Room not found or host unreachable.'));
          }
        }, 12000);

        peer.on('open', (localId) => {
          const hostPeerId = `${ROOM_PREFIX}${code}`;
          const conn = peer.connect(hostPeerId, { reliable: true });
          this.clientConnection = conn;

          conn.on('open', () => {
            // Send join message to host (paint only; cinema preset stays strictly local)
            conn.send({
              type: 'join',
              id: localId,
              username: this.localUsername,
              modelTier,
              vehicleType,
              liveryId,
              customColor,
            } as NetworkMessage);
          });

          conn.on('data', (raw: any) => {
            const data = raw as NetworkMessage;
            if (data.type === 'welcome') {
              if (!resolved) {
                resolved = true;
                window.clearTimeout(timeoutId);
                this.roomMode = data.gameMode || 'endless';
                // Register host
                this.knownPlayers.set(data.hostData.id, data.hostData);
                this.callbacks.onRemotePlayerUpdate(data.hostData);

                // Register other players
                for (const p of data.otherPlayers) {
                  if (p.id !== localId) {
                    this.knownPlayers.set(p.id, p);
                    this.callbacks.onRemotePlayerUpdate(p);
                  }
                }
                this.callbacks.onPlayerCountChange(this.knownPlayers.size + 1);
                this.startBroadcasting();
                resolve({
                  hostData: data.hostData,
                  otherPlayers: data.otherPlayers || [],
                  gameMode: this.roomMode,
                });
              }
            } else if (data.type === 'sync') {
              if (data.player.id !== localId) {
                this.knownPlayers.set(data.player.id, data.player);
                this.callbacks.onRemotePlayerUpdate(data.player);
              }
            } else if (data.type === 'leave') {
              this.knownPlayers.delete(data.id);
              this.callbacks.onRemotePlayerLeave(data.id);
              this.callbacks.onPlayerCountChange(this.knownPlayers.size + 1);
            }
          });

          conn.on('close', () => {
            this.callbacks.onError('Disconnected from host.');
            this.leave();
          });

          conn.on('error', (err: any) => {
            const msg = `Connection error: ${err.message || 'Room not found'}`;
            if (!resolved) {
              resolved = true;
              window.clearTimeout(timeoutId);
              this.leave();
              reject(new Error(msg));
            } else {
              this.callbacks.onError(msg);
            }
          });
        });

        peer.on('error', (err: any) => {
          const msg =
            err.type === 'peer-unavailable'
              ? 'Room not found. Check the code and try again.'
              : `Network error: ${err.message || err.type || 'Failed to connect'}`;
          if (!resolved) {
            resolved = true;
            window.clearTimeout(timeoutId);
            this.leave();
            reject(new Error(msg));
          } else {
            this.callbacks.onError(msg);
          }
        });
      } catch (err: any) {
        reject(err);
      }
    });
  }

  private handleHostIncomingConnection(conn: DataConnection): void {
    const peerId = conn.peer;
    this.connections.set(peerId, conn);

    conn.on('data', (raw: any) => {
      const data = raw as NetworkMessage;
      if (data.type === 'join') {
        // Send welcome package containing host transform and all current remote players
        const hostTransform = this.localTransformGetter?.();
        if (hostTransform) {
          const otherPlayersList = Array.from(this.knownPlayers.values());
          conn.send({
            type: 'welcome',
            hostData: hostTransform,
            otherPlayers: otherPlayersList,
            gameMode: this.roomMode,
          } as NetworkMessage);
        }

        this.callbacks.onPlayerCountChange(this.connections.size + 1);
      } else if (data.type === 'sync') {
        this.knownPlayers.set(data.player.id, data.player);
        this.callbacks.onRemotePlayerUpdate(data.player);

        // Relay to all other connected clients
        this.broadcastToClients(data, peerId);
      }
    });

    conn.on('close', () => {
      this.connections.delete(peerId);
      this.knownPlayers.delete(peerId);
      this.callbacks.onRemotePlayerLeave(peerId);
      this.callbacks.onPlayerCountChange(this.connections.size + 1);

      // Inform remaining clients
      this.broadcastToClients({ type: 'leave', id: peerId });
    });

    conn.on('error', () => {
      this.connections.delete(peerId);
      this.knownPlayers.delete(peerId);
      this.callbacks.onRemotePlayerLeave(peerId);
      this.callbacks.onPlayerCountChange(this.connections.size + 1);
    });
  }

  private broadcastToClients(msg: NetworkMessage, excludePeerId?: string): void {
    for (const [id, conn] of this.connections.entries()) {
      if (id !== excludePeerId && conn.open) {
        try {
          conn.send(msg);
        } catch {
          // ignore transient send failures
        }
      }
    }
  }

  private startBroadcasting(): void {
    if (this.broadcastInterval !== null) {
      window.clearInterval(this.broadcastInterval);
    }

    // ~25 updates per second (40ms)
    this.broadcastInterval = window.setInterval(() => {
      if (!this.localTransformGetter) return;
      const transform = this.localTransformGetter();
      if (!transform) return;

      const packet: NetworkMessage = {
        type: 'sync',
        player: transform,
      };

      if (this.isHost) {
        this.broadcastToClients(packet);
      } else if (this.clientConnection && this.clientConnection.open) {
        try {
          this.clientConnection.send(packet);
        } catch {
          // ignore
        }
      }
    }, 40);
  }

  public leave(): void {
    if (this.broadcastInterval !== null) {
      window.clearInterval(this.broadcastInterval);
      this.broadcastInterval = null;
    }

    for (const conn of this.connections.values()) {
      try {
        conn.close();
      } catch {}
    }
    this.connections.clear();

    if (this.clientConnection) {
      try {
        this.clientConnection.close();
      } catch {}
      this.clientConnection = null;
    }

    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {}
      this.peer = null;
    }

    for (const id of this.knownPlayers.keys()) {
      this.callbacks.onRemotePlayerLeave(id);
    }
    this.knownPlayers.clear();
    this.roomCode = null;
    this.isHost = false;
  }
}
