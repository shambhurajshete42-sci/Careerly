import type { VehicleId } from './types';

export const ROOM_NAME = 'dune_room';
export const MAX_PLAYERS = 8;
export const ROOM_CODE_LENGTH = 5;
export const DEFAULT_SERVER_PORT = 2567;
export const NET_SEND_HZ = 20;
export const INTERP_DELAY_MS = 110;
export const RECONNECT_SECONDS = 30;

export const PLAYER_COLORS = [
  '#ff7a29', // Sunset Orange
  '#38bdf8', // Sky Cyan
  '#f43f5e', // Canyon Rose
  '#22c55e', // Oasis Emerald
  '#facc15', // Dune Gold
  '#a855f7', // Twilight Violet
  '#fb7185', // Coral
  '#14b8a6', // Mirage Teal
];

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerNetState {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  speedKmh: number;
  steer: number;
  grounded: number;
  handbrake: boolean;
  /** Wheel spin angles (up to 6 wheels for the 6x6 Hauler). */
  wRot: number[];
  /** Wheel suspension lengths (up to 6 wheels for the 6x6 Hauler). */
  wSusp: number[];
}

export interface JoinRoomOptions {
  name: string;
  vehicleId?: VehicleId;
  color?: string;
  seed?: number;
}

export interface RoomLookupResponse {
  roomId: string;
  roomCode: string;
  seed: number;
  players: number;
  maxPlayers: number;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, ROOM_CODE_LENGTH);
}

export function sanitizePlayerName(raw: string | undefined, fallback = 'Rider'): string {
  const cleaned = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
  return cleaned.length > 0 ? cleaned : fallback;
}
