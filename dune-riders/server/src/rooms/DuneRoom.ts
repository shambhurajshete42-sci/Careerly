import { Room, type Client } from 'colyseus';
import {
  MAX_PLAYERS,
  PLAYER_COLORS,
  RECONNECT_SECONDS,
  sanitizePlayerName,
  type JoinRoomOptions,
  type PlayerNetState,
} from '@shared/protocol';
import { DEFAULT_SEED, PLAYABLE_HALF } from '@shared/terrain';
import {
  generateUniqueRoomCode,
  registerRoom,
  unregisterRoom,
} from '../roomRegistry';
import { DuneRoomState, PlayerSchema } from '../schema/DuneRoomState';

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class DuneRoom extends Room<{ state: DuneRoomState }> {
  maxClients = MAX_PLAYERS;
  private roomCode = '';

  onCreate(options: JoinRoomOptions): void {
    const state = new DuneRoomState();
    const rawSeed = Number(options?.seed);
    state.seed =
      Number.isFinite(rawSeed) && rawSeed > 0
        ? Math.floor(rawSeed) % 9999999
        : DEFAULT_SEED;

    this.roomCode = generateUniqueRoomCode();
    state.roomCode = this.roomCode;
    state.maxPlayers = MAX_PLAYERS;

    this.state = state;
    this.setPatchRate(50); // 20 Hz state sync patches

    registerRoom({
      roomId: this.roomId,
      roomCode: this.roomCode,
      seed: state.seed,
      maxPlayers: MAX_PLAYERS,
      getPlayerCount: () => this.state.players.size,
    });

    this.onMessage('state', (client, payload: PlayerNetState) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload) return;

      const limit = PLAYABLE_HALF + 10;
      if (isFiniteNum(payload.x)) player.x = clamp(payload.x, -limit, limit);
      if (isFiniteNum(payload.y)) player.y = clamp(payload.y, -20, 220);
      if (isFiniteNum(payload.z)) player.z = clamp(payload.z, -limit, limit);

      if (
        isFiniteNum(payload.qx) &&
        isFiniteNum(payload.qy) &&
        isFiniteNum(payload.qz) &&
        isFiniteNum(payload.qw)
      ) {
        const len = Math.hypot(payload.qx, payload.qy, payload.qz, payload.qw) || 1;
        player.qx = payload.qx / len;
        player.qy = payload.qy / len;
        player.qz = payload.qz / len;
        player.qw = payload.qw / len;
      }

      if (isFiniteNum(payload.vx)) player.vx = clamp(payload.vx, -120, 120);
      if (isFiniteNum(payload.vy)) player.vy = clamp(payload.vy, -120, 120);
      if (isFiniteNum(payload.vz)) player.vz = clamp(payload.vz, -120, 120);
      if (isFiniteNum(payload.speedKmh)) player.speedKmh = Math.round(clamp(payload.speedKmh, -80, 300));
      if (isFiniteNum(payload.steer)) player.steer = clamp(payload.steer, -1.2, 1.2);
      if (isFiniteNum(payload.grounded)) player.grounded = Math.round(clamp(payload.grounded, 0, 4));
      player.handbrake = Boolean(payload.handbrake);

      if (Array.isArray(payload.wRot)) {
        if (isFiniteNum(payload.wRot[0])) player.wRot0 = payload.wRot[0];
        if (isFiniteNum(payload.wRot[1])) player.wRot1 = payload.wRot[1];
        if (isFiniteNum(payload.wRot[2])) player.wRot2 = payload.wRot[2];
        if (isFiniteNum(payload.wRot[3])) player.wRot3 = payload.wRot[3];
        if (isFiniteNum(payload.wRot[4])) player.wRot4 = payload.wRot[4];
        if (isFiniteNum(payload.wRot[5])) player.wRot5 = payload.wRot[5];
      }
      if (Array.isArray(payload.wSusp)) {
        if (isFiniteNum(payload.wSusp[0])) player.wSusp0 = clamp(payload.wSusp[0], 0, 2.5);
        if (isFiniteNum(payload.wSusp[1])) player.wSusp1 = clamp(payload.wSusp[1], 0, 2.5);
        if (isFiniteNum(payload.wSusp[2])) player.wSusp2 = clamp(payload.wSusp[2], 0, 2.5);
        if (isFiniteNum(payload.wSusp[3])) player.wSusp3 = clamp(payload.wSusp[3], 0, 2.5);
        if (isFiniteNum(payload.wSusp[4])) player.wSusp4 = clamp(payload.wSusp[4], 0, 2.5);
        if (isFiniteNum(payload.wSusp[5])) player.wSusp5 = clamp(payload.wSusp[5], 0, 2.5);
      }
    });

    // Live vehicle & paint color switching in multiplayer
    this.onMessage('vehicle', (client, payload: { vehicleId?: string; color?: string }) => {
      const player = this.state.players.get(client.sessionId);
      if (!player || !payload) return;
      if (typeof payload.vehicleId === 'string' && /^[a-z]{3,12}$/.test(payload.vehicleId)) {
        player.vehicleId = payload.vehicleId;
      }
      if (typeof payload.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(payload.color)) {
        player.color = payload.color;
      }
    });

    console.log(`[DuneRoom] Created room ${this.roomCode} (id=${this.roomId}, seed=${state.seed})`);
  }

  private pickFreeSeat(): number {
    const used = new Set<number>();
    this.state.players.forEach((p) => used.add(p.seatIndex));
    for (let i = 0; i < MAX_PLAYERS; i++) {
      if (!used.has(i)) return i;
    }
    return 0;
  }

  onJoin(client: Client, options: JoinRoomOptions): void {
    const seatIndex = this.pickFreeSeat();
    const player = new PlayerSchema();
    player.sessionId = client.sessionId;
    player.seatIndex = seatIndex;
    player.name = sanitizePlayerName(options?.name, `Rider ${seatIndex + 1}`);
    player.color =
      typeof options?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(options.color)
        ? options.color
        : PLAYER_COLORS[seatIndex % PLAYER_COLORS.length];
    player.vehicleId = options?.vehicleId || 'buggy';
    player.connected = true;

    // Fan players neatly in a 2x4 starting grid behind the banner
    const col = seatIndex % 4;
    const row = Math.floor(seatIndex / 4);
    player.x = (col - 1.5) * 4.2;
    player.z = -row * 6.5;
    player.y = 4.0;

    if (!this.state.hostId) {
      this.state.hostId = client.sessionId;
    }

    this.state.players.set(client.sessionId, player);
    this.broadcast('toast', `${player.name} joined the desert`, { except: client });
    console.log(`[DuneRoom ${this.roomCode}] ${player.name} joined (${this.state.players.size}/${MAX_PLAYERS})`);
  }

  async onDrop(client: Client): Promise<void> {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      player.connected = false;
      this.broadcast('toast', `${player.name} disconnected (waiting ${RECONNECT_SECONDS}s)...`);
      console.log(`[DuneRoom ${this.roomCode}] ${player.name} dropped — allowing reconnection`);
    }

    try {
      await this.allowReconnection(client, RECONNECT_SECONDS);
    } catch {
      // Reconnection timed out; Colyseus proceeds to onLeave
    }
  }

  onReconnect(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    if (player) {
      player.connected = true;
      this.broadcast('toast', `${player.name} reconnected!`, { except: client });
      console.log(`[DuneRoom ${this.roomCode}] ${player.name} reconnected`);
    }
  }

  onLeave(client: Client): void {
    const player = this.state.players.get(client.sessionId);
    const name = player?.name ?? 'Rider';
    this.state.players.delete(client.sessionId);

    if (this.state.hostId === client.sessionId) {
      const nextHost = this.state.players.keys().next().value;
      this.state.hostId = nextHost ?? '';
    }

    this.broadcast('toast', `${name} left the room`);
    console.log(`[DuneRoom ${this.roomCode}] ${name} left (${this.state.players.size}/${MAX_PLAYERS})`);
  }

  onDispose(): void {
    unregisterRoom(this.roomCode);
    console.log(`[DuneRoom ${this.roomCode}] Disposed`);
  }
}
