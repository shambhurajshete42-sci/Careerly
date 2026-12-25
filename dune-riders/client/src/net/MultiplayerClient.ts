import { Client, getStateCallbacks, type Room } from '@colyseus/sdk';
import type { VehicleId } from '@shared/types';
import {
  DEFAULT_SERVER_PORT,
  ROOM_NAME,
  normalizeRoomCode,
  type JoinRoomOptions,
  type PlayerNetState,
  type RoomLookupResponse,
} from '@shared/protocol';

const SESSION_KEY = 'dune_riders_reconnect_session';

export interface PlayerMeta {
  sessionId: string;
  name: string;
  color: string;
  vehicleId: string;
  seatIndex: number;
  connected: boolean;
}

export type ConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting';

export interface MultiplayerEvents {
  onStatus: (status: ConnectionStatus) => void;
  onPlayerAdd: (meta: PlayerMeta, initial: PlayerNetState, isLocal: boolean) => void;
  onPlayerUpdate: (meta: PlayerMeta, state: PlayerNetState, isLocal: boolean) => void;
  onPlayerRemove: (sessionId: string) => void;
  onToast: (message: string) => void;
}

interface StoredSession {
  reconnectionToken: string;
  roomCode: string;
  name: string;
}

function getServerUrls(): { http: string; ws: string } {
  const custom = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
  if (custom) {
    const http = custom.replace(/\/$/, '');
    const ws = http.replace(/^http/, 'ws');
    return { http, ws };
  }
  const proto = window.location.protocol === 'https:' ? 'https' : 'http';
  const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const host = window.location.hostname || 'localhost';
  return {
    http: `${proto}://${host}:${DEFAULT_SERVER_PORT}`,
    ws: `${wsProto}://${host}:${DEFAULT_SERVER_PORT}`,
  };
}

export interface JoinedRoomInfo {
  roomCode: string;
  seed: number;
  sessionId: string;
  seatIndex: number;
  color: string;
}

export class MultiplayerClient {
  private client: Client;
  private httpBase: string;
  private room: Room | null = null;
  private events: MultiplayerEvents;
  private reconnecting = false;
  private manualLeave = false;

  constructor(events: MultiplayerEvents) {
    this.events = events;
    const urls = getServerUrls();
    this.httpBase = urls.http;
    this.client = new Client(urls.ws);
  }

  get sessionId(): string | null {
    return this.room?.sessionId ?? null;
  }

  get isConnected(): boolean {
    return this.room !== null;
  }

  async createRoom(name: string, seed?: number, vehicleId: VehicleId = 'buggy', color?: string): Promise<JoinedRoomInfo> {
    this.manualLeave = false;
    this.events.onStatus('connecting');
    try {
      const opts: JoinRoomOptions = { name, seed, vehicleId, color };
      const room = await this.client.create(ROOM_NAME, opts);
      return await this.attachRoom(room, name);
    } catch (err) {
      this.events.onStatus('offline');
      throw this.friendlyError(err);
    }
  }

  async joinByCode(rawCode: string, name: string, vehicleId: VehicleId = 'buggy', color?: string): Promise<JoinedRoomInfo> {
    this.manualLeave = false;
    const code = normalizeRoomCode(rawCode);
    this.events.onStatus('connecting');
    try {
      const res = await fetch(`${this.httpBase}/api/rooms/${encodeURIComponent(code)}`);
      if (!res.ok) {
        let msg = `Room "${code}" not found.`;
        try {
          const data = (await res.json()) as { error?: string };
          if (data.error) msg = data.error;
        } catch {
          // keep default message
        }
        throw new Error(msg);
      }
      const info = (await res.json()) as RoomLookupResponse;
      const room = await this.client.joinById(info.roomId, { name, vehicleId, color } satisfies JoinRoomOptions);
      return await this.attachRoom(room, name);
    } catch (err) {
      this.events.onStatus('offline');
      throw this.friendlyError(err);
    }
  }

  async tryReconnectFromStorage(): Promise<JoinedRoomInfo | null> {
    let stored: StoredSession | null = null;
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (raw) stored = JSON.parse(raw) as StoredSession;
    } catch {
      return null;
    }
    if (!stored?.reconnectionToken) return null;

    this.manualLeave = false;
    this.events.onStatus('reconnecting');
    try {
      const room = await this.client.reconnect(stored.reconnectionToken);
      return await this.attachRoom(room, stored.name);
    } catch {
      this.clearStoredSession();
      this.events.onStatus('offline');
      return null;
    }
  }

  private friendlyError(err: unknown): Error {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('Failed to fetch') || msg.includes('ECONNREFUSED') || msg.includes('NetworkError')) {
      return new Error('Multiplayer server is offline. Run "npm run dev:server" and try again.');
    }
    return err instanceof Error ? err : new Error(msg);
  }

  private saveStoredSession(room: Room, roomCode: string, name: string): void {
    try {
      const data: StoredSession = {
        reconnectionToken: room.reconnectionToken,
        roomCode,
        name,
      };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(data));
    } catch {
      // ignore storage errors
    }
  }

  private clearStoredSession(): void {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  private extractMeta(p: Record<string, unknown>, sessionId: string): PlayerMeta {
    return {
      sessionId,
      name: String(p.name ?? 'Rider'),
      color: String(p.color ?? '#ff7a29'),
      vehicleId: String(p.vehicleId ?? 'buggy'),
      seatIndex: Number(p.seatIndex ?? 0),
      connected: p.connected !== false,
    };
  }

  private extractState(p: Record<string, unknown>): PlayerNetState {
    return {
      x: Number(p.x ?? 0),
      y: Number(p.y ?? 4),
      z: Number(p.z ?? 0),
      qx: Number(p.qx ?? 0),
      qy: Number(p.qy ?? 0),
      qz: Number(p.qz ?? 0),
      qw: Number(p.qw ?? 1),
      vx: Number(p.vx ?? 0),
      vy: Number(p.vy ?? 0),
      vz: Number(p.vz ?? 0),
      speedKmh: Number(p.speedKmh ?? 0),
      steer: Number(p.steer ?? 0),
      grounded: Number(p.grounded ?? 4),
      handbrake: Boolean(p.handbrake),
      wRot: [
        Number(p.wRot0 ?? 0),
        Number(p.wRot1 ?? 0),
        Number(p.wRot2 ?? 0),
        Number(p.wRot3 ?? 0),
        Number(p.wRot4 ?? 0),
        Number(p.wRot5 ?? 0),
      ],
      wSusp: [
        Number(p.wSusp0 ?? 0.55),
        Number(p.wSusp1 ?? 0.55),
        Number(p.wSusp2 ?? 0.55),
        Number(p.wSusp3 ?? 0.55),
        Number(p.wSusp4 ?? 0.55),
        Number(p.wSusp5 ?? 0.55),
      ],
    };
  }

  private async attachRoom(room: Room, playerName: string): Promise<JoinedRoomInfo> {
    this.room = room;
    this.events.onStatus('connected');

    // Wait briefly for initial room state patch so roomCode & seed are ready
    await new Promise<void>((resolve) => {
      const s = room.state as Record<string, unknown> | undefined;
      if (s && s.roomCode) {
        resolve();
        return;
      }
      const timeout = setTimeout(resolve, 1500);
      room.onStateChange.once(() => {
        clearTimeout(timeout);
        resolve();
      });
    });

    const stateObj = room.state as Record<string, unknown>;
    const roomCode = String(stateObj?.roomCode || '');
    const seed = Number(stateObj?.seed || 4242);
    this.saveStoredSession(room, roomCode, playerName);

    const $ = getStateCallbacks(room);
    const playersMap = (room.state as { players: unknown }).players;

    // Register existing and newly added players
    $(playersMap).onAdd((player: Record<string, unknown>, sessionId: string) => {
      const isLocal = sessionId === room.sessionId;
      this.events.onPlayerAdd(
        this.extractMeta(player, sessionId),
        this.extractState(player),
        isLocal
      );

      $(player).onChange(() => {
        this.events.onPlayerUpdate(
          this.extractMeta(player, sessionId),
          this.extractState(player),
          isLocal
        );
      });
    });

    $(playersMap).onRemove((_player: Record<string, unknown>, sessionId: string) => {
      this.events.onPlayerRemove(sessionId);
    });

    room.onMessage('toast', (msg: string) => {
      if (typeof msg === 'string') {
        this.events.onToast(msg);
      }
    });

    room.onDrop(() => {
      if (this.manualLeave) return;
      this.events.onStatus('reconnecting');
      this.events.onToast('Connection lost — attempting to reconnect...');
      this.attemptAutoReconnect(playerName);
    });

    room.onLeave(() => {
      if (this.manualLeave) {
        this.clearStoredSession();
        this.events.onStatus('offline');
      } else if (!this.reconnecting) {
        this.clearStoredSession();
        this.events.onStatus('offline');
        this.events.onToast('Disconnected from room.');
      }
    });

    // Resolve local seat index & color
    let seatIndex = 0;
    let color = '#ff7a29';
    const mapAny = playersMap as { get?: (k: string) => Record<string, unknown> | undefined };
    const selfP = mapAny?.get?.(room.sessionId);
    if (selfP) {
      seatIndex = Number(selfP.seatIndex ?? 0);
      color = String(selfP.color ?? '#ff7a29');
    }

    return {
      roomCode,
      seed,
      sessionId: room.sessionId,
      seatIndex,
      color,
    };
  }

  private async attemptAutoReconnect(playerName: string): Promise<void> {
    if (this.reconnecting || this.manualLeave || !this.room) return;
    this.reconnecting = true;
    const token = this.room.reconnectionToken;

    for (let attempt = 1; attempt <= 5; attempt++) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      if (this.manualLeave) break;
      try {
        const room = await this.client.reconnect(token);
        this.reconnecting = false;
        this.events.onToast('Reconnected to room!');
        await this.attachRoom(room, playerName);
        return;
      } catch {
        // retry
      }
    }

    this.reconnecting = false;
    this.room = null;
    this.clearStoredSession();
    this.events.onStatus('offline');
    this.events.onToast('Could not reconnect — returned to offline mode.');
  }

  sendState(state: PlayerNetState): void {
    if (!this.room || this.reconnecting) return;
    try {
      this.room.send('state', state);
    } catch {
      // ignore send failures during brief disconnects
    }
  }

  sendVehicleChoice(vehicleId: VehicleId, color: string): void {
    if (!this.room || this.reconnecting) return;
    try {
      this.room.send('vehicle', { vehicleId, color });
    } catch {
      // ignore
    }
  }

  async leave(): Promise<void> {
    this.manualLeave = true;
    this.reconnecting = false;
    this.clearStoredSession();
    const room = this.room;
    this.room = null;
    if (room) {
      try {
        await room.leave(true);
      } catch {
        // ignore
      }
    }
    this.events.onStatus('offline');
  }
}
